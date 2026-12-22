'use server';

import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentAcademicTermId } from '@/app/actions/enrollments';
import type { LmsLearningActivity, Course, OnlineLesson } from '@/lib/types';
import {
  getRecordingAccessForStudent,
  recordingAccessDeniedMessage,
  type RecordingAccessStatus,
} from '@/lib/recording-access';

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

const STAFF_ROLES = new Set(['superadmin', 'admin', 'staff', 'teacher']);

// These admin actions return raw recording URLs, so they must never be callable
// by a student session (RLS alone would still allow enrolled courses).
async function isStaffUser(supabase: SupabaseServerClient): Promise<boolean> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();

  return !!profile && STAFF_ROLES.has(profile.role);
}

export async function hasRecordedClassesAccess(studentId: string): Promise<boolean> {
  const supabase = await createClient();
  const access = await getRecordingAccessForStudent(supabase, studentId);
  return access.allowed;
}

async function getStudentIdForUser(
  supabase: SupabaseServerClient,
  userId: string,
): Promise<string | null> {
  const { data } = await supabase
    .from('students')
    .select('id')
    .eq('profile_id', userId)
    .maybeSingle();

  return data?.id ?? null;
}

const RECORDED_VIEWS_PAGE_SIZE = 1000;

// Supabase caps unbounded selects at 1000 rows (PostgREST default), which made
// the admin view totals silently stick at exactly 1000. Page through the table
// so the counts stay exact as viewing history grows past that mark.
async function fetchRecordedClassViews(
  supabase: SupabaseServerClient,
  lessonIds?: string[],
): Promise<Array<{ id: string; online_lesson_id: string; student_id: string; viewed_at: string }>> {
  const views: Array<{ id: string; online_lesson_id: string; student_id: string; viewed_at: string }> = [];
  let from = 0;

  for (;;) {
    let query = supabase
      .from('recorded_class_views')
      .select('id, online_lesson_id, student_id, viewed_at')
      .order('online_lesson_id', { ascending: true })
      .order('viewed_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + RECORDED_VIEWS_PAGE_SIZE - 1);

    if (lessonIds && lessonIds.length > 0) {
      query = query.in('online_lesson_id', lessonIds);
    }

    const { data, error } = await query;
    if (error) {
      console.error('Error fetching recorded class views:', error.message);
      break;
    }

    const batch = (data ?? []) as Array<{ id: string; online_lesson_id: string; student_id: string; viewed_at: string }>;
    views.push(...batch);
    if (batch.length < RECORDED_VIEWS_PAGE_SIZE) break;
    from += RECORDED_VIEWS_PAGE_SIZE;
  }

  return views;
}

// Resolves the authenticated student and enforces the fee-based recording policy
// on the server. This is called before a recording URL is released or a view is
// recorded, so the client cannot bypass the lock by calling the action directly.
async function assertRecordingAccess(
  supabase: SupabaseServerClient,
  userId: string,
): Promise<{ studentId: string; access: RecordingAccessStatus }> {
  const studentId = await getStudentIdForUser(supabase, userId);
  if (!studentId) throw new Error('Student record not found.');

  const access = await getRecordingAccessForStudent(supabase, studentId);
  if (!access.allowed) {
    throw new Error(recordingAccessDeniedMessage(access));
  }

  return { studentId, access };
}

// Denied students still see the lesson title and progress row, but the actual
// recording link and passcode never leave the server.
function applyRecordingAccess(lesson: OnlineLesson, access: RecordingAccessStatus): OnlineLesson {
  if (lesson.class_type !== 'recorded' || access.allowed) return lesson;

  return {
    ...lesson,
    recording_url: null,
    passcode: null,
    recording_locked: true,
  };
}

export async function getLearningActivitiesByCourse(courseId: string) {
  const supabase = await createClient();
  
  const { data, error } = await supabase
    .from('lms_learning_activities')
    .select(`
      *,
      course:courses(*)
    `)
    .eq('course_id', courseId)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching learning activities:', error);
    return [];
  }

  return data as LmsLearningActivity[];
}

export async function getLearningActivityById(activityId: string) {
  const supabase = await createClient();
  
  const { data, error } = await supabase
    .from('lms_learning_activities')
    .select(`
      *,
      course:courses(*),
      creator:profiles(id, full_name, email),
      updater:profiles(id, full_name, email)
    `)
    .eq('id', activityId)
    .single();

  if (error) {
    console.error('Error fetching learning activity:', error);
    return null;
  }

  return data as LmsLearningActivity;
}

export async function createLearningActivity(formData: FormData) {
  const supabase = await createClient();
  
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !(await isStaffUser(supabase))) {
    return { success: false, error: 'Unauthorized' };
  }

  const courseId = formData.get('course_id') as string;
  const name = formData.get('name') as string;
  const externalUrl = formData.get('external_url') as string;
  const description = formData.get('description') as string | null;
  const displayDescription = formData.get('display_description') === 'true';
  const provider = formData.get('provider') as 'zoom' | 'microsoft_teams' | 'google_meet' | 'moodle' | 'external_link';
  const launchMode = formData.get('launch_mode') as 'iframe' | 'zoom_sdk' | 'same_tab';
  const status = formData.get('status') as 'active' | 'inactive';

  // Validate URL
  try {
    const url = new URL(externalUrl);
    if (!['http:', 'https:'].includes(url.protocol)) {
      return { success: false, error: 'URL must use http:// or https://' };
    }
  } catch {
    return { success: false, error: 'Invalid URL format' };
  }

  const { data, error } = await supabase
    .from('lms_learning_activities')
    .insert({
      course_id: courseId,
      name,
      external_url: externalUrl,
      description,
      display_description: displayDescription,
      provider,
      launch_mode: launchMode,
      status,
      created_by: user.id,
    })
    .select()
    .single();

  if (error) {
    console.error('Error creating learning activity:', error);
    return { success: false, error: error.message };
  }

  return { success: true, data };
}

export async function updateLearningActivity(activityId: string, formData: FormData) {
  const supabase = await createClient();
  
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !(await isStaffUser(supabase))) {
    return { success: false, error: 'Unauthorized' };
  }

  const name = formData.get('name') as string;
  const externalUrl = formData.get('external_url') as string;
  const description = formData.get('description') as string | null;
  const displayDescription = formData.get('display_description') === 'true';
  const provider = formData.get('provider') as 'zoom' | 'microsoft_teams' | 'google_meet' | 'moodle' | 'external_link';
  const launchMode = formData.get('launch_mode') as 'iframe' | 'zoom_sdk' | 'same_tab';
  const status = formData.get('status') as 'active' | 'inactive';

  // Validate URL
  try {
    const url = new URL(externalUrl);
    if (!['http:', 'https:'].includes(url.protocol)) {
      return { success: false, error: 'URL must use http:// or https://' };
    }
  } catch {
    return { success: false, error: 'Invalid URL format' };
  }

  const { data, error } = await supabase
    .from('lms_learning_activities')
    .update({
      name,
      external_url: externalUrl,
      description,
      display_description: displayDescription,
      provider,
      launch_mode: launchMode,
      status,
      updated_by: user.id,
    })
    .eq('id', activityId)
    .select()
    .single();

  if (error) {
    console.error('Error updating learning activity:', error);
    return { success: false, error: error.message };
  }

  return { success: true, data };
}

export async function deleteLearningActivity(activityId: string) {
  const supabase = await createClient();
  
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !(await isStaffUser(supabase))) {
    return { success: false, error: 'Unauthorized' };
  }

  const { error } = await supabase
    .from('lms_learning_activities')
    .delete()
    .eq('id', activityId);

  if (error) {
    console.error('Error deleting learning activity:', error);
    return { success: false, error: error.message };
  }

  return { success: true };
}

// Students only see online content for units they registered in the current
// semester (active enrollments in the current academic term).
async function getCurrentSemesterCourseIds(
  supabase: SupabaseServerClient,
  studentId: string,
): Promise<string[]> {
  const termId = await getCurrentAcademicTermId();
  if (!termId) return [];

  const { data, error } = await supabase
    .from('enrollments')
    .select('course_id')
    .eq('student_id', studentId)
    .eq('term_id', termId)
    .eq('status', 'active');

  if (error) {
    console.error('Error fetching current semester enrollments:', error);
    return [];
  }

  return Array.from(new Set((data ?? []).map((row) => row.course_id as string)));
}

async function isCourseInCurrentSemester(
  supabase: SupabaseServerClient,
  studentId: string,
  courseId: string,
): Promise<boolean> {
  const courseIds = await getCurrentSemesterCourseIds(supabase, studentId);
  return courseIds.includes(courseId);
}

async function getStudentIntakeIds(
  supabase: SupabaseServerClient,
  studentId: string,
): Promise<string[]> {
  const ids = new Set<string>();

  const { data: student } = await supabase
    .from('students')
    .select('intake_id')
    .eq('id', studentId)
    .maybeSingle();

  if (student?.intake_id) ids.add(student.intake_id as string);

  const { data: links, error } = await supabase
    .from('student_intakes')
    .select('intake_id')
    .eq('student_id', studentId);

  if (error) {
    console.error('Error fetching student intakes:', error);
  } else {
    for (const link of links ?? []) {
      if (link.intake_id) ids.add(link.intake_id as string);
    }
  }

  return Array.from(ids);
}

function lessonMatchesStudentIntake(
  lesson: Pick<OnlineLesson, 'intake_id'>,
  studentIntakeIds: string[],
): boolean {
  if (!lesson.intake_id) return true;
  return studentIntakeIds.includes(lesson.intake_id);
}

export async function getStudentLearningActivities() {
  const supabase = await createClient();
  
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return [];
  }

  const studentId = await getStudentIdForUser(supabase, user.id);
  if (!studentId) return [];

  const courseIds = await getCurrentSemesterCourseIds(supabase, studentId);
  if (courseIds.length === 0) {
    return [];
  }

  // Get active learning activities for enrolled courses
  const { data: activities, error: activitiesError } = await supabase
    .from('lms_learning_activities')
    .select(`
      *,
      course:courses(*)
    `)
    .in('course_id', courseIds)
    .eq('status', 'active')
    .order('created_at', { ascending: false });

  if (activitiesError) {
    console.error('Error fetching learning activities:', activitiesError);
    return [];
  }

  return activities as LmsLearningActivity[];
}

export async function getStudentLearningActivitiesByCourse(courseId: string) {
  const supabase = await createClient();
  
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return [];
  }

  const studentId = await getStudentIdForUser(supabase, user.id);
  if (!studentId) return [];

  if (!(await isCourseInCurrentSemester(supabase, studentId, courseId))) {
    return [];
  }

  // Get active learning activities for this course
  const { data: activities, error: activitiesError } = await supabase
    .from('lms_learning_activities')
    .select(`
      *,
      course:courses(*)
    `)
    .eq('course_id', courseId)
    .eq('status', 'active')
    .order('created_at', { ascending: false });

  if (activitiesError) {
    console.error('Error fetching learning activities:', activitiesError);
    return [];
  }

  return activities as LmsLearningActivity[];
}

// ONLINE LESSONS ACTIONS - Simplified for Zoom class publishing

export async function getOnlineLessonsByCourse(courseId: string) {
  const supabase = await createClient();
  if (!(await isStaffUser(supabase))) return [];
  
  const { data, error } = await supabase
    .from('online_lessons')
    .select(`
      *,
      course:courses(*)
    `)
    .eq('course_id', courseId)
    .order('scheduled_date', { ascending: true })
    .order('start_time', { ascending: true })
    .order('display_order', { ascending: true });

  if (error) {
    console.error('Error fetching online lessons:', error);
    return [];
  }

  return data as OnlineLesson[];
}

export async function getOnlineLessonById(lessonId: string) {
  const supabase = await createClient();
  if (!(await isStaffUser(supabase))) return null;
  
  const { data, error } = await supabase
    .from('online_lessons')
    .select(`
      *,
      course:courses(*)
    `)
    .eq('id', lessonId)
    .single();

  if (error) {
    console.error('Error fetching online lesson:', error);
    return null;
  }

  return data as OnlineLesson;
}

export async function getAllOnlineLessons() {
  const supabase = await createClient();
  if (!(await isStaffUser(supabase))) return [];
  
  const { data, error } = await supabase
    .from('online_lessons')
    .select(`
      *,
      course:courses(*)
    `)
    .order('scheduled_date', { ascending: true })
    .order('start_time', { ascending: true });

  if (error) {
    console.error('Error fetching all online lessons:', error);
    return [];
  }

  return data as OnlineLesson[];
}

export interface RecordedClassLessonStats {
  totalViews: number;
  uniqueViewers: number;
  viewerIds: string[];
}

export interface RecordedClassLesson extends OnlineLesson {
  stats: RecordedClassLessonStats;
}

export interface RecordedClassUnitGroup {
  courseId: string | null;
  code: string | null;
  name: string;
  assigned: boolean;
  lessonCount: number;
  totalViews: number;
  publishedCount: number;
  lessons: RecordedClassLesson[];
}

export interface RecordedClassProgramGroup {
  programId: string | null;
  code: string | null;
  name: string;
  unitCount: number;
  lessonCount: number;
  totalViews: number;
  publishedCount: number;
  draftCount: number;
  units: RecordedClassUnitGroup[];
}

export interface RecordedClassesData {
  programs: RecordedClassProgramGroup[];
  stats: {
    totalClasses: number;
    publishedClasses: number;
    totalViews: number;
    uniqueViewers: number;
    programCount: number;
    unitCount: number;
  };
}

export async function getRecordedClassesHierarchy(): Promise<RecordedClassesData> {
  const supabase = await createClient();

  const emptyStats = {
    totalClasses: 0,
    publishedClasses: 0,
    totalViews: 0,
    uniqueViewers: 0,
    programCount: 0,
    unitCount: 0,
  };

  if (!(await isStaffUser(supabase))) {
    return { programs: [], stats: emptyStats };
  }

  const { data: lessons, error } = await supabase
    .from('online_lessons')
    .select(`
      *,
      course:courses(*),
      program:programs(*),
      intake:intakes(*)
    `)
    .eq('class_type', 'recorded')
    .order('display_order', { ascending: true })
    .order('created_at', { ascending: true });

  if (error) {
    console.error('Error fetching recorded classes:', error);
    return { programs: [], stats: emptyStats };
  }

  const typedLessons = (lessons || []) as OnlineLesson[];

  // Paged query for all view stats (avoids N+1 per lesson and the 1000-row cap)
  const views =
    typedLessons.length > 0
      ? await fetchRecordedClassViews(supabase, typedLessons.map((l) => l.id))
      : [];

  const viewsByLesson = new Map<string, { totalViews: number; viewers: Set<string> }>();
  const allViewers = new Set<string>();
  for (const view of views) {
    allViewers.add(view.student_id);
    const entry = viewsByLesson.get(view.online_lesson_id) || { totalViews: 0, viewers: new Set<string>() };
    entry.totalViews++;
    entry.viewers.add(view.student_id);
    viewsByLesson.set(view.online_lesson_id, entry);
  }

  const programMap = new Map<string, RecordedClassProgramGroup>();

  for (const lesson of typedLessons) {
    const viewStats = viewsByLesson.get(lesson.id) || { totalViews: 0, viewers: new Set<string>() };

    const programKey = lesson.program_id || '__no_program__';
    let programGroup = programMap.get(programKey);
    if (!programGroup) {
      programGroup = {
        programId: lesson.program_id,
        code: lesson.program?.code ?? null,
        name: lesson.program?.name ?? 'Unknown Programme',
        unitCount: 0,
        lessonCount: 0,
        totalViews: 0,
        publishedCount: 0,
        draftCount: 0,
        units: [],
      };
      programMap.set(programKey, programGroup);
    }

    const course = lesson.course ?? null;
    const unitKey = course?.id ?? '__unassigned__';
    let unitGroup = programGroup.units.find(u => (u.courseId ?? '__unassigned__') === unitKey);
    if (!unitGroup) {
      unitGroup = {
        courseId: course?.id ?? null,
        code: course?.code ?? null,
        name: course ? (course.code && course.name !== course.code ? `${course.code} – ${course.name}` : course.code || course.name) : 'Unit Not Assigned',
        assigned: !!course,
        lessonCount: 0,
        totalViews: 0,
        publishedCount: 0,
        lessons: [],
      };
      programGroup.units.push(unitGroup);
    }

    unitGroup.lessons.push({
      ...lesson,
      stats: { totalViews: viewStats.totalViews, uniqueViewers: viewStats.viewers.size, viewerIds: Array.from(viewStats.viewers) },
    });
  }

  // Aggregate counts and sort groups alphabetically
  const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
  const programs = Array.from(programMap.values())
    .sort((a, b) => collator.compare(a.name, b.name))
    .map(programGroup => {
      programGroup.units.sort((a, b) => {
        if (!a.assigned) return 1;
        if (!b.assigned) return -1;
        return collator.compare(a.code || a.name, b.code || b.name);
      });

      for (const unitGroup of programGroup.units) {
        unitGroup.lessonCount = unitGroup.lessons.length;
        unitGroup.totalViews = unitGroup.lessons.reduce((sum, l) => sum + l.stats.totalViews, 0);
        unitGroup.publishedCount = unitGroup.lessons.filter(l => l.is_published).length;

        programGroup.lessonCount += unitGroup.lessonCount;
        programGroup.totalViews += unitGroup.totalViews;
        programGroup.publishedCount += unitGroup.publishedCount;
      }
      programGroup.draftCount = programGroup.lessonCount - programGroup.publishedCount;
      programGroup.unitCount = programGroup.units.filter(u => u.assigned).length;

      return programGroup;
    });

  return {
    programs,
    stats: {
      totalClasses: typedLessons.length,
      publishedClasses: typedLessons.filter(l => l.is_published).length,
      totalViews: views.length,
      uniqueViewers: allViewers.size,
      programCount: programs.length,
      unitCount: programs.reduce((sum, p) => sum + p.unitCount, 0),
    },
  };
}

export async function createOnlineLesson(formData: FormData) {
  const supabase = await createClient();
  
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !(await isStaffUser(supabase))) {
    return { success: false, error: 'Unauthorized' };
  }

  const courseId = formData.get('course_id') as string;
  const programId = formData.get('program_id') as string | null;
  const title = formData.get('title') as string;
  const topic = formData.get('topic') as string | null;
  const description = formData.get('description') as string | null;
  const scheduledDate = formData.get('scheduled_date') as string | null;
  const startTime = formData.get('start_time') as string | null;
  const endTime = formData.get('end_time') as string | null;
  const zoomUrl = formData.get('zoom_url') as string | null;
  const recordingUrl = formData.get('recording_url') as string | null;
  const zoomMeetingId = formData.get('zoom_meeting_id') as string | null;
  const passcode = formData.get('passcode') as string | null;
  const classType = formData.get('class_type') as 'live' | 'recorded' | null;
  const intakeId = ((formData.get('intake_id') as string | null) ?? '').trim();
  const isPublished = formData.get('is_published') === 'true';

  if (!intakeId) {
    return { success: false, error: 'Intake is required' };
  }

  // Get program_id and unit_name from the selected course (source of truth),
  // falling back to the explicitly selected programme if the course lookup fails
  let finalProgramId = programId;
  let unitName = null;
  
  if (courseId) {
    const { data: course } = await supabase
      .from('courses')
      .select('program_id, name')
      .eq('id', courseId)
      .single();
    
    if (course) {
      finalProgramId = course.program_id ?? programId;
      unitName = course.name;
    }
  }

  // For recorded classes, recording_url is required
  if (classType === 'recorded' && !recordingUrl) {
    return { success: false, error: 'Recording URL is required for recorded classes' };
  }

  // For live classes, scheduling is required
  if (classType === 'live' && (!scheduledDate || !startTime || !endTime || !zoomUrl)) {
    return { success: false, error: 'Scheduled date, time, and Zoom URL are required for live classes' };
  }

  // Validate URLs if provided
  if (zoomUrl) {
    try {
      const url = new URL(zoomUrl);
      if (!['http:', 'https:'].includes(url.protocol)) {
        return { success: false, error: 'Zoom URL must use http:// or https://' };
      }
    } catch {
      return { success: false, error: 'Invalid Zoom URL format' };
    }
  }

  if (recordingUrl) {
    try {
      const url = new URL(recordingUrl);
      if (!['http:', 'https:'].includes(url.protocol)) {
        return { success: false, error: 'Recording URL must use http:// or https://' };
      }
    } catch {
      return { success: false, error: 'Invalid recording URL format' };
    }
  }

  // Validate times for live classes
  if (startTime && endTime && startTime >= endTime) {
    return { success: false, error: 'End time must be after start time' };
  }

  // New recorded classes go to the end of their unit's manual order.
  let displayOrder = 1;
  if (classType === 'recorded' && courseId) {
    const { data: lastOrdered } = await supabase
      .from('online_lessons')
      .select('display_order')
      .eq('class_type', 'recorded')
      .eq('course_id', courseId)
      .eq('intake_id', intakeId)
      .order('display_order', { ascending: false })
      .limit(1)
      .maybeSingle();

    displayOrder = (lastOrdered?.display_order ?? 0) + 1;
  }

  const { data, error } = await supabase
    .from('online_lessons')
    .insert({
      course_id: courseId,
      program_id: finalProgramId,
      unit_name: unitName,
      title,
      topic,
      description,
      scheduled_date: scheduledDate,
      start_time: startTime,
      end_time: endTime,
      zoom_url: zoomUrl,
      recording_url: recordingUrl,
      zoom_meeting_id: zoomMeetingId,
      passcode,
      class_type: classType || 'live',
      intake_id: intakeId,
      is_published: isPublished,
      display_order: displayOrder,
    })
    .select()
    .single();

  if (error) {
    console.error('Error creating online lesson:', error);
    return { success: false, error: error.message };
  }

  return { success: true, data };
}

export async function updateOnlineLesson(lessonId: string, formData: FormData) {
  const supabase = await createClient();
  
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !(await isStaffUser(supabase))) {
    return { success: false, error: 'Unauthorized' };
  }

  const { data: existingLesson, error: existingError } = await supabase
    .from('online_lessons')
    .select('*')
    .eq('id', lessonId)
    .single();

  if (existingError || !existingLesson) {
    return { success: false, error: 'Online lesson not found' };
  }

  // Preserve existing values for any field not included in the edit form
  // (for example scheduling/Zoom fields when editing a recorded class).
  const readField = (key: string, fallback: string | null) =>
    formData.has(key) ? (formData.get(key) as string | null) : fallback;

  const courseId = formData.has('course_id')
    ? ((formData.get('course_id') as string) || existingLesson.course_id)
    : existingLesson.course_id;
  const programId = formData.has('program_id')
    ? (formData.get('program_id') as string | null)
    : existingLesson.program_id;
  const title = formData.has('title')
    ? ((formData.get('title') as string) || existingLesson.title)
    : existingLesson.title;
  const topic = readField('topic', existingLesson.topic);
  const description = readField('description', existingLesson.description);
  const scheduledDate = readField('scheduled_date', existingLesson.scheduled_date);
  const startTime = readField('start_time', existingLesson.start_time);
  const endTime = readField('end_time', existingLesson.end_time);
  const zoomUrl = readField('zoom_url', existingLesson.zoom_url);
  const recordingUrl = readField('recording_url', existingLesson.recording_url);
  const zoomMeetingId = readField('zoom_meeting_id', existingLesson.zoom_meeting_id);
  const passcode = readField('passcode', existingLesson.passcode);
  const classType = formData.has('class_type')
    ? ((formData.get('class_type') as 'live' | 'recorded' | null) || existingLesson.class_type)
    : existingLesson.class_type;
  const intakeId = formData.has('intake_id')
    ? (((formData.get('intake_id') as string | null) ?? '').trim())
    : ((existingLesson.intake_id as string | null) ?? '').trim();
  const isPublished = formData.has('is_published')
    ? formData.get('is_published') === 'true'
    : existingLesson.is_published;

  if (!intakeId) {
    return { success: false, error: 'Intake is required' };
  }

  // Get program_id and unit_name from the selected course (source of truth),
  // falling back to the explicitly selected programme if the course lookup fails
  let finalProgramId = programId;
  let unitName = existingLesson.unit_name;
  
  if (courseId) {
    const { data: course } = await supabase
      .from('courses')
      .select('program_id, name')
      .eq('id', courseId)
      .single();
    
    if (course) {
      finalProgramId = course.program_id ?? programId;
      unitName = course.name;
    }
  }

  // Validate URLs if provided
  if (zoomUrl) {
    try {
      const url = new URL(zoomUrl);
      if (!['http:', 'https:'].includes(url.protocol)) {
        return { success: false, error: 'Zoom URL must use http:// or https://' };
      }
    } catch {
      return { success: false, error: 'Invalid Zoom URL format' };
    }
  }

  if (recordingUrl) {
    try {
      const url = new URL(recordingUrl);
      if (!['http:', 'https:'].includes(url.protocol)) {
        return { success: false, error: 'Recording URL must use http:// or https://' };
      }
    } catch {
      return { success: false, error: 'Invalid recording URL format' };
    }
  }

  // Validate times for live classes
  if (startTime && endTime && startTime >= endTime) {
    return { success: false, error: 'End time must be after start time' };
  }

  // When a recorded class is moved to a different unit, place it at the end of
  // that unit's manual order instead of reusing its old position number.
  let displayOrder: number | undefined;
  if (classType === 'recorded' && courseId) {
    if (existingLesson.course_id !== courseId || existingLesson.intake_id !== intakeId) {
      const { data: lastOrdered } = await supabase
        .from('online_lessons')
        .select('display_order')
        .eq('class_type', 'recorded')
        .eq('course_id', courseId)
        .eq('intake_id', intakeId)
        .neq('id', lessonId)
        .order('display_order', { ascending: false })
        .limit(1)
        .maybeSingle();

      displayOrder = (lastOrdered?.display_order ?? 0) + 1;
    }
  }

  const { data, error } = await supabase
    .from('online_lessons')
    .update({
      course_id: courseId,
      program_id: finalProgramId,
      unit_name: unitName,
      title,
      topic,
      description,
      scheduled_date: scheduledDate,
      start_time: startTime,
      end_time: endTime,
      zoom_url: zoomUrl,
      recording_url: recordingUrl,
      zoom_meeting_id: zoomMeetingId,
      passcode,
      class_type: classType,
      intake_id: intakeId,
      is_published: isPublished,
      ...(displayOrder !== undefined ? { display_order: displayOrder } : {}),
    })
    .eq('id', lessonId)
    .select()
    .single();

  if (error) {
    console.error('Error updating online lesson:', error);
    return { success: false, error: error.message };
  }

  return { success: true, data };
}

export async function changeRecordedLessonIntake(lessonId: string, intakeId: string) {
  const supabase = await createClient();

  if (!(await isStaffUser(supabase))) {
    return { success: false, error: 'Unauthorized' };
  }

  const targetIntakeId = intakeId.trim();
  if (!targetIntakeId) {
    return { success: false, error: 'Intake is required' };
  }

  const { data: intake, error: intakeError } = await supabase
    .from('intakes')
    .select('id')
    .eq('id', targetIntakeId)
    .maybeSingle();

  if (intakeError) {
    console.error('Error validating intake:', intakeError);
    return { success: false, error: 'Failed to load intake' };
  }

  if (!intake) {
    return { success: false, error: 'Selected intake was not found' };
  }

  const { data: lesson, error: lessonError } = await supabase
    .from('online_lessons')
    .select('id, course_id, program_id, class_type, intake_id')
    .eq('id', lessonId)
    .single();

  if (lessonError || !lesson) {
    console.error('Error loading recorded class:', lessonError);
    return { success: false, error: 'Recorded class not found' };
  }

  if (lesson.class_type !== 'recorded') {
    return { success: false, error: 'Only recorded classes can be moved between intakes' };
  }

  if (lesson.intake_id === targetIntakeId) {
    return { success: true, data: lesson };
  }

  // Place the class at the end of its unit's manual order in the new intake.
  let lastQuery = supabase
    .from('online_lessons')
    .select('display_order')
    .eq('class_type', 'recorded')
    .eq('intake_id', targetIntakeId)
    .neq('id', lessonId)
    .order('display_order', { ascending: false })
    .limit(1);

  if (lesson.course_id) {
    lastQuery = lastQuery.eq('course_id', lesson.course_id);
  } else if (lesson.program_id) {
    lastQuery = lastQuery.is('course_id', null).eq('program_id', lesson.program_id);
  } else {
    lastQuery = lastQuery.is('course_id', null).is('program_id', null);
  }

  const { data: lastOrdered, error: orderError } = await lastQuery.maybeSingle();

  if (orderError) {
    console.error('Error loading intake ordering:', orderError);
    return { success: false, error: 'Failed to order recorded classes in the selected intake' };
  }

  const displayOrder = (lastOrdered?.display_order ?? 0) + 1;

  const { data, error } = await supabase
    .from('online_lessons')
    .update({ intake_id: targetIntakeId, display_order: displayOrder })
    .eq('id', lessonId)
    .select()
    .single();

  if (error) {
    console.error('Error changing recorded class intake:', error);
    return { success: false, error: error.message };
  }

  return { success: true, data };
}

export type RecordedClassMoveDirection = 'top' | 'up' | 'down';

// Persists a manual reorder for one recorded class within its unit.
// Positions are rewritten as 1..n for every sibling so gaps from deleted
// classes never break the ordering.
export async function moveRecordedLesson(
  lessonId: string,
  direction: RecordedClassMoveDirection,
) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !(await isStaffUser(supabase))) {
    return { success: false, error: 'Unauthorized' };
  }

  const { data: lesson, error: lessonError } = await supabase
    .from('online_lessons')
    .select('id, course_id, program_id, class_type, intake_id')
    .eq('id', lessonId)
    .single();

  if (lessonError || !lesson) {
    console.error('Error loading recorded class for reorder:', lessonError);
    return { success: false, error: 'Recorded class not found' };
  }

  if (lesson.class_type !== 'recorded') {
    return { success: false, error: 'Only recorded classes can be reordered' };
  }

  // Siblings are the recorded classes shown together under the same unit.
  let siblingsQuery = supabase
    .from('online_lessons')
    .select('id')
    .eq('class_type', 'recorded')
    .order('display_order', { ascending: true })
    .order('created_at', { ascending: true });

  if (lesson.course_id) {
    siblingsQuery = siblingsQuery.eq('course_id', lesson.course_id);
  } else if (lesson.program_id) {
    siblingsQuery = siblingsQuery.is('course_id', null).eq('program_id', lesson.program_id);
  } else {
    siblingsQuery = siblingsQuery.is('course_id', null).is('program_id', null);
  }

  if (lesson.intake_id) {
    siblingsQuery = siblingsQuery.eq('intake_id', lesson.intake_id);
  } else {
    siblingsQuery = siblingsQuery.is('intake_id', null);
  }

  const { data: siblings, error: siblingsError } = await siblingsQuery;

  if (siblingsError) {
    console.error('Error loading sibling recorded classes:', siblingsError);
    return { success: false, error: 'Failed to load recorded classes' };
  }

  const ids = (siblings ?? []).map(s => s.id);
  const currentIndex = ids.indexOf(lessonId);

  if (currentIndex === -1) {
    return { success: false, error: 'Recorded class is not in an ordered list' };
  }

  const targetIndex =
    direction === 'top'
      ? 0
      : direction === 'up'
        ? Math.max(0, currentIndex - 1)
        : Math.min(ids.length - 1, currentIndex + 1);

  if (targetIndex === currentIndex) {
    return { success: true };
  }

  const reordered = [...ids];
  reordered.splice(currentIndex, 1);
  reordered.splice(targetIndex, 0, lessonId);

  const results = await Promise.all(
    reordered.map((id, index) =>
      supabase
        .from('online_lessons')
        .update({ display_order: index + 1 })
        .eq('id', id),
    ),
  );

  const failed = results.find(result => result.error);
  if (failed?.error) {
    console.error('Error saving recorded class order:', failed.error);
    return { success: false, error: 'Failed to save the new order' };
  }

  return { success: true };
}

export async function deleteOnlineLesson(lessonId: string) {
  const supabase = await createClient();
  
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !(await isStaffUser(supabase))) {
    return { success: false, error: 'Unauthorized' };
  }

  const { error } = await supabase
    .from('online_lessons')
    .delete()
    .eq('id', lessonId);

  if (error) {
    console.error('Error deleting online lesson:', error);
    return { success: false, error: error.message };
  }

  return { success: true };
}

export async function trackRecordedClassView(lessonId: string) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: 'Not authenticated.' };
  }

  const { studentId } = await assertRecordingAccess(supabase, user.id);

  // Online lesson rows are only readable server-side for students; use the
  // admin client after verifying auth, access, semester and intake below.
  const admin = createAdminClient();
  const { data: lesson } = await admin
    .from('online_lessons')
    .select('course_id, class_type, is_published, intake_id')
    .eq('id', lessonId)
    .maybeSingle();

  if (!lesson?.is_published) {
    return {
      success: false,
      error: 'This class is not available.',
    };
  }
  if (lesson.class_type !== 'recorded') {
    return {
      success: false,
      error: 'Only recorded classes can be marked as viewed.',
    };
  }
  if (!(await isCourseInCurrentSemester(supabase, studentId, lesson.course_id as string))) {
    return {
      success: false,
      error: 'You can only access classes for units registered in your current semester.',
    };
  }

  if (lesson.intake_id) {
    const studentIntakeIds = await getStudentIntakeIds(supabase, studentId);
    if (!lessonMatchesStudentIntake({ intake_id: lesson.intake_id as string }, studentIntakeIds)) {
      return {
        success: false,
        error: 'This class belongs to a different intake.',
      };
    }
  }

  const { data, error } = await supabase
    .from('recorded_class_views')
    .insert({
      online_lesson_id: lessonId,
      student_id: studentId,
    })
    .select()
    .single();

  if (error) {
    console.error('Error tracking view:', error);
    return { success: false, error: error.message };
  }

  return { success: true, data };
}

export async function getRecordedClassViewStats(lessonId: string) {
  const supabase = await createClient();
  
  const views = await fetchRecordedClassViews(supabase, [lessonId]);

  const totalViews = views.length;
  const uniqueViewers = new Set(views.map(v => v.student_id)).size;
  const lastViewed = views.length > 0 
    ? views.sort((a, b) => new Date(b.viewed_at).getTime() - new Date(a.viewed_at).getTime())[0].viewed_at
    : null;

  return { totalViews, uniqueViewers, lastViewed };
}

export async function getAllRecordedClassViewStats() {
  const supabase = await createClient();
  
  const views = await fetchRecordedClassViews(supabase);

  const totalViews = views.length;
  const uniqueViewers = new Set(views.map(v => v.student_id)).size;

  return { totalViews, uniqueViewers };
}

export async function getRecordedClassViewStatsMap(lessonIds: string[]) {
  const supabase = await createClient();
  
  const views = lessonIds.length > 0 ? await fetchRecordedClassViews(supabase, lessonIds) : [];

  const statsMap: Record<string, { totalViews: number; uniqueViewers: number; lastViewed: string | null }> = {};
  
  // Initialize all lessons with 0 views
  lessonIds.forEach(id => {
    statsMap[id] = { totalViews: 0, uniqueViewers: 0, lastViewed: null };
  });

  // Count views per lesson
  views.forEach(view => {
    if (!statsMap[view.online_lesson_id]) {
      statsMap[view.online_lesson_id] = { totalViews: 0, uniqueViewers: 0, lastViewed: null };
    }
    
    statsMap[view.online_lesson_id].totalViews++;
    
    // Track last viewed time
    if (!statsMap[view.online_lesson_id].lastViewed || 
        new Date(view.viewed_at) > new Date(statsMap[view.online_lesson_id].lastViewed || '')) {
      statsMap[view.online_lesson_id].lastViewed = view.viewed_at;
    }
  });

  // Count unique students per lesson
  lessonIds.forEach(lessonId => {
    const lessonViews = views.filter(v => v.online_lesson_id === lessonId);
    const uniqueStudents = new Set(lessonViews.map(v => v.student_id)).size;
    statsMap[lessonId].uniqueViewers = uniqueStudents;
  });

  return statsMap;
}

// Student actions - get lessons for enrolled courses only
export async function getStudentOnlineLessons() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return [];
  }

  const authenticatedStudentId = await getStudentIdForUser(supabase, user.id);
  if (!authenticatedStudentId) return [];

  const access = await getRecordingAccessForStudent(supabase, authenticatedStudentId);
  const courseIds = await getCurrentSemesterCourseIds(supabase, authenticatedStudentId);
  if (courseIds.length === 0) return [];
  const studentIntakeIds = await getStudentIntakeIds(supabase, authenticatedStudentId);

  const admin = createAdminClient();
  const { data, error } = await admin
    .from('online_lessons')
    .select(`
      *,
      course:courses(*),
      program:programs(*)
    `)
    .in('course_id', courseIds)
    .eq('is_published', true)
    .order('scheduled_date', { ascending: true })
    .order('start_time', { ascending: true })
    .order('display_order', { ascending: true });

  if (error) {
    console.error('Error fetching student online lessons:', error);
    return [];
  }

  return (data as OnlineLesson[])
    .filter((lesson) => lessonMatchesStudentIntake(lesson, studentIntakeIds))
    .map(lesson => applyRecordingAccess(lesson, access));
}

export async function getStudentOnlineLessonsByCourse(courseId: string) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return [];
  }

  const studentId = await getStudentIdForUser(supabase, user.id);
  if (!studentId) return [];

  const access = await getRecordingAccessForStudent(supabase, studentId);
  
  // Verify the unit is registered in the student's current semester
  if (!(await isCourseInCurrentSemester(supabase, studentId, courseId))) {
    return [];
  }
  const studentIntakeIds = await getStudentIntakeIds(supabase, studentId);

  const admin = createAdminClient();
  const { data, error } = await admin
    .from('online_lessons')
    .select(`
      *,
      course:courses(*)
    `)
    .eq('course_id', courseId)
    .eq('is_published', true)
    .order('scheduled_date', { ascending: true })
    .order('start_time', { ascending: true })
    .order('display_order', { ascending: true });

  if (error) {
    console.error('Error fetching student online lessons by course:', error);
    return [];
  }

  return (data as OnlineLesson[])
    .filter((lesson) => lessonMatchesStudentIntake(lesson, studentIntakeIds))
    .map(lesson => applyRecordingAccess(lesson, access));
}

export interface StudentLearningUnit {
  courseId: string;
  courseName: string;
  courseCode: string;
  enrollmentStatus: 'active' | 'completed';
  recordedLessons: OnlineLesson[];
  liveLessons: OnlineLesson[];
  materials: LmsLearningActivity[];
  viewedLessonIds: string[];
  progress: number; // 0..1
  progressStatus: 'not-started' | 'in-progress' | 'completed';
}

export interface StudentLearningProgram {
  programId: string; // UNASSIGNED_PROGRAM_KEY when the unit has no programme
  programName: string;
  programCode: string;
  units: StudentLearningUnit[];
  unitCount: number;
  completedUnits: number;
  pendingUnits: number;
  progress: number; // mean of unit progress, 0..1
}

export interface StudentLearningData {
  programs: StudentLearningProgram[];
  totalUnits: number;
  totalCompletedUnits: number;
  totalRecorded: number;
  totalViewed: number;
  recordingAccess?: RecordingAccessStatus;
}

const UNASSIGNED_PROGRAM_KEY = '__unassigned__';

export async function getStudentLearningHierarchy(): Promise<StudentLearningData> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { programs: [], totalUnits: 0, totalCompletedUnits: 0, totalRecorded: 0, totalViewed: 0 };
  }

  const studentId = await getStudentIdForUser(supabase, user.id);
  if (!studentId) {
    return { programs: [], totalUnits: 0, totalCompletedUnits: 0, totalRecorded: 0, totalViewed: 0 };
  }

  const recordingAccess = await getRecordingAccessForStudent(supabase, studentId);
  const studentIntakeIds = await getStudentIntakeIds(supabase, studentId);
  const empty: StudentLearningData = {
    programs: [],
    totalUnits: 0,
    totalCompletedUnits: 0,
    totalRecorded: 0,
    totalViewed: 0,
    recordingAccess,
  };

  // 1. Only units registered in the current semester (current academic term)
  const termId = await getCurrentAcademicTermId();
  if (!termId) return empty;

  const { data: enrollments, error: enrollmentError } = await supabase
    .from('enrollments')
    .select('course_id, status, course:courses(*, program:programs(*))')
    .eq('student_id', studentId)
    .eq('term_id', termId)
    .eq('status', 'active');

  if (enrollmentError) {
    console.error('Error fetching enrollments:', enrollmentError);
    return empty;
  }

  const unitMap = new Map<string, { course: Course; status: 'active' | 'completed' }>();
  for (const row of enrollments ?? []) {
    const course = (Array.isArray(row.course) ? row.course[0] : row.course) as Course | null;
    if (!course) continue;
    unitMap.set(row.course_id, { course, status: 'active' });
  }

  const courseIds = Array.from(unitMap.keys());
  if (courseIds.length === 0) return empty;

  // 2-4. Lessons, activities, and this student's recorded-class views.
  // Lessons are fetched with the admin client (after restricting courses to
  // active enrollments in the current term) because students no longer have a
  // direct SELECT policy on online_lessons that would expose recording URLs.
  const admin = createAdminClient();
  const [lessonsRes, activitiesRes, viewsRes] = await Promise.all([
    admin
      .from('online_lessons')
      .select('*, course:courses(*)')
      .in('course_id', courseIds)
      .eq('is_published', true)
      .order('scheduled_date', { ascending: true, nullsFirst: false })
      .order('start_time', { ascending: true })
      .order('display_order', { ascending: true }),
    supabase
      .from('lms_learning_activities')
      .select('*, course:courses(*)')
      .in('course_id', courseIds)
      .eq('status', 'active')
      .order('created_at', { ascending: false }),
    supabase
      .from('recorded_class_views')
      .select('online_lesson_id')
      .eq('student_id', studentId),
  ]);

  if (lessonsRes.error) console.error('Error fetching lessons:', lessonsRes.error);
  if (activitiesRes.error) console.error('Error fetching activities:', activitiesRes.error);
  if (viewsRes.error) console.error('Error fetching recorded views:', viewsRes.error);

  const viewedIds = new Set((viewsRes.data ?? []).map(v => v.online_lesson_id));
  const lessonsByCourse = new Map<string, OnlineLesson[]>();
  for (const lesson of (lessonsRes.data ?? []) as OnlineLesson[]) {
    if (!lessonMatchesStudentIntake(lesson, studentIntakeIds)) continue;
    const list = lessonsByCourse.get(lesson.course_id) ?? [];
    list.push(applyRecordingAccess(lesson, recordingAccess));
    lessonsByCourse.set(lesson.course_id, list);
  }
  const activitiesByCourse = new Map<string, LmsLearningActivity[]>();
  for (const activity of (activitiesRes.data ?? []) as LmsLearningActivity[]) {
    const list = activitiesByCourse.get(activity.course_id) ?? [];
    list.push(activity);
    activitiesByCourse.set(activity.course_id, list);
  }

  // Group units under their course's programme — never mixed across programmes
  const programGroups = new Map<string, StudentLearningProgram>();

  for (const [courseId, { course, status }] of unitMap) {
    const lessons = lessonsByCourse.get(courseId) ?? [];
    const recordedLessons = lessons.filter(l => l.class_type === 'recorded');
    const liveLessons = lessons.filter(l => l.class_type !== 'recorded');
    const materials = activitiesByCourse.get(courseId) ?? [];
    const unitViewed = recordedLessons.filter(l => viewedIds.has(l.id)).length;

    const progress = status === 'completed'
      ? 1
      : recordedLessons.length > 0
        ? unitViewed / recordedLessons.length
        : 0;
    const progressStatus: StudentLearningUnit['progressStatus'] =
      status === 'completed' || progress === 1
        ? 'completed'
        : progress === 0
          ? 'not-started'
          : 'in-progress';

    const unit: StudentLearningUnit = {
      courseId,
      courseName: course.name,
      courseCode: course.code ?? '',
      enrollmentStatus: status,
      recordedLessons,
      liveLessons,
      materials,
      viewedLessonIds: recordedLessons.filter(l => viewedIds.has(l.id)).map(l => l.id),
      progress,
      progressStatus,
    };

    const programId = course.program_id ?? UNASSIGNED_PROGRAM_KEY;
    let group = programGroups.get(programId);
    if (!group) {
      group = {
        programId,
        programName: course.program?.name ?? 'Other Units',
        programCode: course.program?.code ?? '',
        units: [],
        unitCount: 0,
        completedUnits: 0,
        pendingUnits: 0,
        progress: 0,
      };
      programGroups.set(programId, group);
    }
    group.units.push(unit);
  }

  const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
  const programs = Array.from(programGroups.values())
    .map(group => {
      group.units.sort((a, b) =>
        collator.compare(a.courseCode || a.courseName, b.courseCode || b.courseName) ||
        collator.compare(a.courseName, b.courseName));
      group.unitCount = group.units.length;
      group.completedUnits = group.units.filter(u => u.enrollmentStatus === 'completed').length;
      group.pendingUnits = group.unitCount - group.completedUnits;
      group.progress = group.units.length > 0
        ? group.units.reduce((sum, u) => sum + u.progress, 0) / group.units.length
        : 0;
      return group;
    })
    .sort((a, b) => collator.compare(a.programName, b.programName));

  const allUnits = programs.flatMap(p => p.units);
  return {
    programs,
    totalUnits: allUnits.length,
    totalCompletedUnits: allUnits.filter(u => u.enrollmentStatus === 'completed').length,
    totalRecorded: allUnits.reduce((sum, u) => sum + u.recordedLessons.length, 0),
    totalViewed: allUnits.reduce((sum, u) => sum + u.viewedLessonIds.length, 0),
    recordingAccess,
  };
}
