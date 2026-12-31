'use server';

import { createClient } from '@/lib/supabase/server';
import { createAdminClient, findAuthUserByEmail } from '@/lib/supabase/admin';
import { revalidatePath } from 'next/cache';
import { isValidEmailAddress, normalizeEmail } from '@/lib/email';
import { findProfileByEmail, findStudentsByEmail } from '@/lib/student-email';
import {
  deregisterStudentEnrollmentsAndFees,
  isRestrictedStudentStatus,
} from '@/lib/student-deregistration-fees';
import type { StudentStatus } from '@/lib/types';
import { uploadStudentPassportPhoto } from '@/lib/student-photo';
import { logAudit } from '@/lib/audit-logger';
import { getCurrentUserRole } from '@/lib/auth';
import { resolveCurrentIntakeId } from '@/lib/intake-assignment';
import { getRecordingAccessForStudents } from '@/lib/recording-access';

async function requireStudentStaff() {
  const role = await getCurrentUserRole();
  if (role !== 'superadmin' && role !== 'admin' && role !== 'staff') {
    return { error: 'You do not have permission to manage student records.' as string };
  }
  return { error: null };
}

function generateTemporaryPassword(length = 12): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*';
  let password = '';
  for (let i = 0; i < length; i++) {
    password += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return password;
}

async function applyPhotoFromForm(
  supabase: Awaited<ReturnType<typeof createClient>>,
  studentId: string,
  formData: FormData
) {
  const photo = formData.get('photo');
  console.log('applyPhotoFromForm (admin) - photo:', photo);
  console.log('applyPhotoFromForm (admin) - photo type:', photo instanceof File ? 'File' : typeof photo);
  console.log('applyPhotoFromForm (admin) - photo size:', photo instanceof File ? photo.size : 'N/A');

  if (!(photo instanceof File) || photo.size === 0) return { photoUrl: undefined as string | undefined };

  console.log('applyPhotoFromForm (admin) - Uploading photo for student:', studentId);
  const upload = await uploadStudentPassportPhoto(supabase, studentId, photo);
  console.log('applyPhotoFromForm (admin) - Upload result:', upload);

  if (upload.error) return { error: upload.error };
  return { photoUrl: upload.url };
}

function firstRelation<T>(value: T | T[] | null | undefined): T | undefined {
  if (Array.isArray(value)) return value[0];
  return value ?? undefined;
}

// Intakes for the list: prefer the junction table (supports multiple
// intakes), and fall back to the legacy students.intake_id relation for
// students who never got a student_intakes row.
function resolveStudentIntakes(student: any, junctionIntakes: any[] | undefined) {
  if (junctionIntakes && junctionIntakes.length > 0) return junctionIntakes;
  const legacyIntake = firstRelation(student.intake);
  return legacyIntake ? [legacyIntake] : [];
}

export async function getStudentLastSeen(): Promise<{
  available: boolean;
  entries: Record<string, string | null>;
  error?: string;
}> {
  const entries: Record<string, string | null> = {};
  try {
    const admin = createAdminClient();
    const perPage = 1000;
    for (let page = 1; page <= 200; page += 1) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
      if (error) return { available: false, entries, error: error.message };
      const batch = data?.users ?? [];
      for (const user of batch) {
        entries[user.id] = user.last_sign_in_at ?? null;
        if (user.email) entries[user.email.toLowerCase()] = user.last_sign_in_at ?? null;
      }
      if (batch.length < perPage) break;
    }
    return { available: true, entries };
  } catch (e) {
    return {
      available: false,
      entries,
      error: e instanceof Error ? e.message : 'Unable to read auth users',
    };
  }
}

export async function getStudentPresence(): Promise<{
  available: boolean;
  entries: Record<string, string>;
  error?: string;
}> {
  const entries: Record<string, string> = {};
  try {
    const admin = createAdminClient();
    const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const { data, error } = await admin
      .from('profiles')
      .select('id, email, last_seen_at')
      .gte('last_seen_at', since);

    if (error) return { available: false, entries, error: error.message };

    for (const profile of data ?? []) {
      if (!profile.last_seen_at) continue;
      entries[profile.id] = profile.last_seen_at;
      if (profile.email) entries[profile.email.toLowerCase()] = profile.last_seen_at;
    }

    return { available: true, entries };
  } catch (e) {
    return {
      available: false,
      entries,
      error: e instanceof Error ? e.message : 'Unable to read presence data',
    };
  }
}

export async function getStudents(search?: string) {
  const supabase = await createClient();
  
  // Get unique students with their programs and legacy intake relation
  let query = supabase
    .from('students')
    .select('*, program:programs(*), intake:intakes(*)')
    .order('created_at', { ascending: false });

  if (search) {
    query = query.or(
      `first_name.ilike.%${search}%,last_name.ilike.%${search}%,email.ilike.%${search}%,student_number.ilike.%${search}%,admission_number.ilike.%${search}%`
    );
  }

  const { data: students, error: studentsError } = await query;
  if (studentsError) throw new Error(studentsError.message);

  // Admitted applicants stay out of the register until any unit-fee payment
  // is recorded; they are listed under Admissions → "waiting for fees".
  const registered = (students ?? []).filter((student) => !student.provisional);
  if (registered.length === 0) return [];

  // Get all student intakes
  const studentIds = registered.map((s) => s.id);
  const { data: studentIntakes, error: intakesError } = await supabase
    .from('student_intakes')
    .select('student_id, intake:intakes(*)')
    .in('student_id', studentIds);
  
  if (intakesError) throw new Error(intakesError.message);

  // Group intakes by student_id
  const intakesByStudent = new Map<string, any[]>();
  studentIntakes?.forEach(si => {
    if (!intakesByStudent.has(si.student_id)) {
      intakesByStudent.set(si.student_id, []);
    }
    intakesByStudent.get(si.student_id)?.push(si.intake);
  });

  // Attach intakes to each student
  const studentsWithIntakes = registered.map((student) => ({
    ...student,
    intakes: resolveStudentIntakes(student, intakesByStudent.get(student.id))
  }));

  // Fee balance and recorded-class access are evaluated in bulk so the list
  // does not fire a query per row.
  const recordingAccess = await getRecordingAccessForStudents(supabase, studentIds);

  return studentsWithIntakes.map((student) => {
    const access = recordingAccess.get(student.id);
    return {
      ...student,
      feeSummary: {
        billed: access?.totalBilled ?? 0,
        paid: access?.totalPaid ?? 0,
        balance: access?.balance ?? 0,
      },
      recordingAccess: access
        ? {
            allowed: access.allowed,
            reason: access.reason,
            override: access.override,
            minAmount: access.studentMinAmount,
            requiredAmount: access.requiredAmount,
          }
        : null,
    };
  });
}

export async function getStudent(id: string) {
  const supabase = await createClient();
  const { data: student, error: studentError } = await supabase
    .from('students')
    .select('*, program:programs(*), intake:intakes(*)')
    .eq('id', id)
    .single();
  
  if (studentError) throw new Error(studentError.message);

  // Get student intakes
  const { data: studentIntakes, error: intakesError } = await supabase
    .from('student_intakes')
    .select('student_id, intake:intakes(*), is_primary, enrollment_date, status')
    .eq('student_id', id);
  
  if (intakesError) throw new Error(intakesError.message);

  const junctionIntakes = studentIntakes?.map(si => ({
    ...si.intake,
    is_primary: si.is_primary,
    enrollment_date: si.enrollment_date,
    status: si.status
  }));

  return {
    ...student,
    intakes: resolveStudentIntakes(student, junctionIntakes)
  };
}

export async function createStudent(formData: FormData) {
  const guard = await requireStudentStaff();
  if (guard.error) return { error: guard.error };
  const supabase = await createClient();
  const adminSupabase = createAdminClient();
  const programId = (formData.get('program_id') as string)?.trim();
  if (!programId) {
    return { error: 'Please select a program. Admission numbers are based on the student program.' };
  }

  const email = normalizeEmail(formData.get('email'));
  const firstName = formData.get('first_name') as string;
  const lastName = formData.get('last_name') as string;
  const phone = (formData.get('phone') as string) || null;

  if (!isValidEmailAddress(email)) {
    return { error: 'Enter a valid email address.' };
  }

  // One email address can only belong to one student account. Match emails
  // case-insensitively so `Student@x.com` cannot create a second record for
  // `student@x.com`.
  const { students: emailMatches, error: emailCheckError } = await findStudentsByEmail(adminSupabase,
    email);
  if (emailCheckError) {
    return { error: 'Error checking for existing student: ' + emailCheckError };
  }
  const existingStudentByEmail = emailMatches[0] ?? null;

  const { data: existingStudentByPhone, error: phoneCheckError } = phone
    ? await supabase
        .from('students')
        .select('id, admission_number, email, phone, first_name, last_name')
        .eq('phone', phone)
        .limit(1)
        .maybeSingle()
    : { data: null, error: null };

  if (phoneCheckError) {
    return { error: 'Error checking for existing student: ' + phoneCheckError.message };
  }

  const existingStudent = existingStudentByEmail ?? existingStudentByPhone;
  if (existingStudent) {
    const matchReason = existingStudentByEmail
      ? 'email'
      : 'phone number';
    return { 
      error: `A student with this ${matchReason} already exists. Student: ${existingStudent.first_name} ${existingStudent.last_name} (${existingStudent.admission_number}). Please check the existing student record instead of creating a duplicate.` 
    };
  }

  // Check if auth user already exists with this email
  const existingAuthLookup = await findAuthUserByEmail(adminSupabase, email);
  if (existingAuthLookup.error) {
    return { error: 'Error checking for existing user: ' + existingAuthLookup.error };
  }
  const existingAuthUser = existingAuthLookup.user;

  let authUserId = existingAuthUser?.id;
  let temporaryPassword = null;

  // Create auth account if it doesn't exist
  if (!existingAuthUser) {
    const { profile: profileWithEmail, error: profileEmailError } = await findProfileByEmail(adminSupabase,
      email);
    if (profileEmailError) {
      return { error: `Failed to check existing accounts: ${profileEmailError}` };
    }
    if (profileWithEmail) {
      return {
        error: `The email ${email} already belongs to another portal account. Each account can only use one email address.`,
      };
    }

    temporaryPassword = generateTemporaryPassword();
    const { data: authData, error: authError } = await ((adminSupabase as any).auth.admin).createUser({
      email,
      password: temporaryPassword,
      email_confirm: true,
      user_metadata: {
        full_name: `${firstName} ${lastName}`,
        role: 'student',
      },
    });

    if (authError) {
      return { error: `Failed to create authentication account: ${authError.message}` };
    }
    authUserId = authData.user.id;

    // Upsert because the auth trigger may already have created the profile.
    const { error: profileError } = await adminSupabase
      .from('profiles')
      .upsert(
        {
          id: authUserId,
          email,
          full_name: `${firstName} ${lastName}`,
          role: 'student',
          must_change_password: true,
        },
        { onConflict: 'id' }
      );

    if (profileError) {
      // Rollback auth user creation if profile creation fails
      await ((adminSupabase as any).auth.admin).deleteUser(authUserId);
      return { error: `Failed to create profile: ${profileError.message}` };
    }
  } else {
    // Never downgrade an existing staff/admin account into a student profile.
    const { data: profile, error: profileLookupError } = await adminSupabase
      .from('profiles')
      .select('role')
      .eq('id', existingAuthUser.id)
      .maybeSingle();

    if (profileLookupError) {
      return { error: `Failed to check existing account: ${profileLookupError.message}` };
    }

    if (profile && profile.role !== 'student') {
      return {
        error: `The email ${email} already belongs to a ${profile.role} account. Use a different email for the student or update the existing account instead.`,
      };
    }

    // Do not create a second student record for an account that is already
    // linked to one.
    const { data: linkedStudent, error: linkedStudentError } = await adminSupabase
      .from('students')
      .select('id, admission_number, first_name, last_name')
      .eq('profile_id', existingAuthUser.id)
      .limit(1)
      .maybeSingle();
    if (linkedStudentError) {
      return { error: `Failed to check linked student record: ${linkedStudentError.message}` };
    }
    if (linkedStudent) {
      return {
        error: `This email already has a student account: ${linkedStudent.first_name} ${linkedStudent.last_name} (${linkedStudent.admission_number}). Only one student account is allowed per email; edit the existing student instead.`,
      };
    }

    const { profile: profileWithEmail, error: profileEmailError } = await findProfileByEmail(adminSupabase,
      email);
    if (profileEmailError) {
      return { error: `Failed to check existing accounts: ${profileEmailError}` };
    }
    if (profileWithEmail && profileWithEmail.id !== existingAuthUser.id) {
      return {
        error: `The email ${email} already belongs to another portal account. Each account can only use one email address.`,
      };
    }

    if (!profile) {
      const { error: profileCreateError } = await adminSupabase
        .from('profiles')
        .upsert(
          {
            id: existingAuthUser.id,
            email: email,
            full_name: `${firstName} ${lastName}`,
            role: 'student',
            must_change_password: true,
          },
          { onConflict: 'id' }
        );

      if (profileCreateError) {
        return { error: `Failed to create profile: ${profileCreateError.message}` };
      }
    }

    authUserId = existingAuthUser.id;
  }

  // Fall back to the current active intake when the form does not pick one,
  // so every student is grouped under an intake on the Students list.
  let intakeId = (formData.get('intake_id') as string) || null;
  if (!intakeId) {
    intakeId = await resolveCurrentIntakeId(supabase);
  }

  const { data, error } = await supabase
    .from('students')
    .insert({
      profile_id: authUserId,
      first_name: firstName,
      last_name: lastName,
      email: email,
      phone: phone,
      date_of_birth: (formData.get('date_of_birth') as string) || null,
      gender: (formData.get('gender') as string) || null,
      nationality: (formData.get('nationality') as string) || null,
      address: (formData.get('address') as string) || null,
      city: (formData.get('city') as string) || null,
      country: (formData.get('country') as string) || 'Kenya',
      emergency_contact_name: (formData.get('emergency_contact_name') as string) || null,
      emergency_contact_phone: (formData.get('emergency_contact_phone') as string) || null,
      program_id: programId,
      intake_id: intakeId,
      study_mode: (formData.get('study_mode') as string)?.trim() || null,
      enrollment_date:
        (formData.get('enrollment_date') as string) ||
        new Date().toISOString().split('T')[0],
      status: (formData.get('status') as StudentStatus) || 'active',
      registration_source: 'staff_registered',
      notes: (formData.get('notes') as string) || null,
      student_number: '',
      admission_number: '',
      lms_sync_status: 'not_synced',
    })
    .select('id, admission_number, student_number')
    .single();

  if (error) {
    // Provide user-friendly error for admission number conflicts
    if (error.message.includes('duplicate key') && error.message.includes('admission_number')) {
      return {
        error: 'Could not generate a unique admission number. Please try again. The system will automatically find the next available number.'
      };
    }
    return { error: error.message };
  }

  // Create the student_intakes junction row (idempotent — migration 058's
  // trigger may already have created it from students.intake_id).
  if (intakeId) {
    const { error: intakeError } = await supabase
      .from('student_intakes')
      .upsert({
        student_id: data.id,
        intake_id: intakeId,
        is_primary: true,
        enrollment_date: (formData.get('enrollment_date') as string) || new Date().toISOString().split('T')[0],
        status: (formData.get('status') as StudentStatus) || 'active',
      }, { onConflict: 'student_id,intake_id' });

    if (intakeError) {
      console.warn('Failed to create student_intakes record:', intakeError.message);
      // Don't fail the entire registration - just log the error
    }
  }

  // Handle passport photo upload if provided
  const photoResult = await applyPhotoFromForm(supabase, data.id as string, formData);
  if (photoResult.error) {
    console.warn('Photo upload failed during student creation (admin), but continuing:', photoResult.error);
    // Don't fail the entire registration - just log the error
  } else if (photoResult.photoUrl) {
    const { error: photoUpdateError } = await supabase
      .from('students')
      .update({ photo_url: photoResult.photoUrl })
      .eq('id', data.id);
    if (photoUpdateError) {
      console.warn('Failed to update photo_url in database (admin), but continuing:', photoUpdateError.message);
    }
  }

  revalidatePath('/dashboard/students');
  revalidatePath(`/dashboard/students/${data.id}`);
  revalidatePath(`/dashboard/students/${data.id}/id-card`);

  // Log audit action
  await logAudit({
    action: 'create',
    module: 'students',
    entityType: 'student',
    entityId: data.id as string,
    entityName: `${firstName} ${lastName} (${data.admission_number ?? data.student_number})`,
    details: `Created student with email: ${email}, program: ${programId}`,
    newValue: {
      first_name: firstName,
      last_name: lastName,
      email,
      phone,
      program_id: programId,
      status: (formData.get('status') as StudentStatus) || 'active',
    },
  });

  return {
    success: true,
    id: data.id,
    admissionNumber: data.admission_number ?? data.student_number,
    temporaryPassword,
    email,
    phone,
    first_name: firstName,
    last_name: lastName,
    authUserId,
  };
}

export async function updateStudent(id: string, formData: FormData) {
  const guard = await requireStudentStaff();
  if (guard.error) return { error: guard.error };
  const supabase = await createClient();
  const adminSupabase = createAdminClient();
  const newStatus = (formData.get('status') as StudentStatus) || undefined;

  const { data: existing, error: existingError } = await supabase
    .from('students')
    .select('status, program_id, intake_id, email, profile_id')
    .eq('id', id)
    .single();

  if (existingError) return { error: existingError.message };
  const nextStatus = newStatus ?? existing.status;

  const rawEmail = formData.get('email');
  const normalizedEmail =
    rawEmail === null ? normalizeEmail(existing.email) : normalizeEmail(rawEmail);
  if (!isValidEmailAddress(normalizedEmail)) {
    return { error: 'Enter a valid email address.' };
  }

  // One email address can only belong to one student account. Ignore the row
  // being edited so saving other changes keeps working.
  const { students: emailMatches, error: emailCheckError } = await findStudentsByEmail(adminSupabase,
    normalizedEmail);
  if (emailCheckError) {
    return { error: `Could not check existing student emails: ${emailCheckError}` };
  }
  const duplicateEmailStudent = emailMatches.find((row) => row.id !== id);
  if (duplicateEmailStudent) {
    return {
      error: `The email ${normalizedEmail} already belongs to ${duplicateEmailStudent.first_name} ${duplicateEmailStudent.last_name} (${duplicateEmailStudent.admission_number}). Each student account can only use one unique email.`,
    };
  }

  const requestedProgramId = (formData.get('program_id') as string) || null;
  if (requestedProgramId && requestedProgramId !== existing.program_id) {
    return {
      error:
        'Programme changes must be made through Student → Programme Enrollment so that the admission number and history are updated safely.',
    };
  }

  const intakeSubmitted = formData.has('intake_id');
  const newIntakeId = intakeSubmitted
    ? ((formData.get('intake_id') as string) || null)
    : (existing.intake_id ?? null);
  const enrollmentDate = formData.get('enrollment_date') as string | null;

  const becomingRestricted =
    isRestrictedStudentStatus(nextStatus) && !isRestrictedStudentStatus(existing.status);

  if (becomingRestricted) {
    const deregistration = await deregisterStudentEnrollmentsAndFees(supabase, id);
    if ('error' in deregistration) return { error: deregistration.error };
  }

  // Handle passport photo upload if provided
  const photoResult = await applyPhotoFromForm(supabase, id, formData);
  if (photoResult.error) {
    console.warn('Photo upload failed during student update (admin), but continuing:', photoResult.error);
    // Don't fail the entire update - just log the error
  }

  // Build update object
  const updateData: Record<string, any> = {
    first_name: (formData.get('first_name') as string) ?? '',
    last_name: (formData.get('last_name') as string) ?? '',
    email: normalizedEmail,
    phone: (formData.get('phone') as string) || null,
    date_of_birth: (formData.get('date_of_birth') as string) || null,
    gender: (formData.get('gender') as string) || null,
    nationality: (formData.get('nationality') as string) || null,
    address: (formData.get('address') as string) || null,
    city: (formData.get('city') as string) || null,
    country: (formData.get('country') as string) || 'Kenya',
    emergency_contact_name: (formData.get('emergency_contact_name') as string) || null,
    emergency_contact_phone: (formData.get('emergency_contact_phone') as string) || null,
    // programme changes are intentionally excluded here; they go through the
    // Programme Enrollment workflow.
    intake_id: newIntakeId,
    status: nextStatus,
    notes: (formData.get('notes') as string) || null,
  };

  if (formData.has('enrollment_date')) {
    updateData.enrollment_date = enrollmentDate || null;
  }

  // Add photo URL if uploaded successfully
  if (photoResult.photoUrl) {
    updateData.photo_url = photoResult.photoUrl;
  }

  // Keep the login account and profile on the same single email as the
  // student record so one account never ends up with two different emails.
  const previousEmail = normalizeEmail(existing.email);
  const emailChanged = normalizedEmail !== previousEmail;
  let accountEmailUpdated = false;
  if (emailChanged) {
    const { profile: profileWithEmail, error: profileEmailError } = await findProfileByEmail(adminSupabase,
      normalizedEmail);
    if (profileEmailError) {
      return { error: `Could not check existing accounts: ${profileEmailError}` };
    }
    if (profileWithEmail && profileWithEmail.id !== existing.profile_id) {
      return {
        error: `The email ${normalizedEmail} already belongs to another portal account. Each account can only use one email address.`,
      };
    }

    const authLookup = await findAuthUserByEmail(adminSupabase, normalizedEmail);
    if (authLookup.error) {
      return { error: `Could not check existing accounts: ${authLookup.error}` };
    }
    if (authLookup.user && authLookup.user.id !== existing.profile_id) {
      return {
        error: `The email ${normalizedEmail} already belongs to another login account. Each account can only use one email address.`,
      };
    }

    if (existing.profile_id) {
      const { error: authEmailError } = await ((adminSupabase as any).auth.admin).updateUserById(
        existing.profile_id,
        { email: normalizedEmail, email_confirm: true }
      );
      if (authEmailError) {
        return { error: `Could not update the login email: ${authEmailError.message}` };
      }

      const { error: profileEmailUpdateError } = await adminSupabase
        .from('profiles')
        .update({ email: normalizedEmail, updated_at: new Date().toISOString() })
        .eq('id', existing.profile_id);
      if (profileEmailUpdateError) {
        if (previousEmail) {
          await ((adminSupabase as any).auth.admin).updateUserById(existing.profile_id, {
            email: previousEmail,
            email_confirm: true,
          });
        }
        return { error: `Could not update the profile email: ${profileEmailUpdateError.message}` };
      }
      accountEmailUpdated = true;
    }
  }

  const { error } = await supabase
    .from('students')
    .update(updateData)
    .eq('id', id);
  if (error) {
    if (accountEmailUpdated && existing.profile_id && previousEmail) {
      await ((adminSupabase as any).auth.admin).updateUserById(existing.profile_id, {
        email: previousEmail,
        email_confirm: true,
      });
      await adminSupabase
        .from('profiles')
        .update({ email: previousEmail })
        .eq('id', existing.profile_id);
    }
    return { error: error.message };
  }

  // Keep student_intakes in sync with the chosen intake. Migration 058's
  // trigger handles primary rows for non-null intakes; clearing an intake must
  // remove stale junction rows explicitly so lists and reports do not keep
  // showing the old intake.
  if (newIntakeId) {
    await supabase
      .from('student_intakes')
      .update({ is_primary: false })
      .eq('student_id', id)
      .neq('intake_id', newIntakeId);

    const { data: existingIntake } = await supabase
      .from('student_intakes')
      .select('id')
      .eq('student_id', id)
      .eq('intake_id', newIntakeId)
      .maybeSingle();

    const junctionDate = enrollmentDate || new Date().toISOString().split('T')[0];
    if (!existingIntake) {
      const { error: intakeInsertError } = await supabase
        .from('student_intakes')
        .insert({
          student_id: id,
          intake_id: newIntakeId,
          is_primary: true,
          enrollment_date: junctionDate,
          status: nextStatus,
        });

      if (intakeInsertError) {
        console.warn('Failed to add student_intakes record:', intakeInsertError.message);
      }
    } else {
      const { error: intakeUpdateError } = await supabase
        .from('student_intakes')
        .update({
          is_primary: true,
          status: nextStatus,
          ...(enrollmentDate ? { enrollment_date: enrollmentDate } : {}),
        })
        .eq('id', existingIntake.id);

      if (intakeUpdateError) {
        console.warn('Failed to update student_intakes record:', intakeUpdateError.message);
      }
    }
  } else if (intakeSubmitted) {
    const { error: intakeDeleteError } = await supabase
      .from('student_intakes')
      .delete()
      .eq('student_id', id);
    if (intakeDeleteError) {
      console.warn('Failed to clear student_intakes records:', intakeDeleteError.message);
    }
  }

  revalidatePath('/dashboard/students');
  revalidatePath(`/dashboard/students/${id}`);
  revalidatePath(`/dashboard/students/${id}/fees`);
  revalidatePath(`/dashboard/students/${id}/id-card`);
  revalidatePath('/dashboard/fees');
  revalidatePath('/student/fees');
  revalidatePath('/student');
  revalidatePath('/student/id-card');

  // Log audit action
  await logAudit({
    action: 'update',
    module: 'students',
    entityType: 'student',
    entityId: id,
    entityName: `${updateData.first_name} ${updateData.last_name}`,
    previousValue: { status: existing.status },
    newValue: { status: nextStatus },
    details: nextStatus !== existing.status ? `Status changed from ${existing.status} to ${nextStatus}` : 'Student details updated',
  });

  return { success: true, id };
}

/**
 * Changes the intake a student is attached to without going through the full
 * edit form. Keeps the student_intakes junction in step so intake filters,
 * reports and the student list stay consistent.
 */
export async function updateStudentIntake(studentId: string, intakeId: string | null) {
  const guard = await requireStudentStaff();
  if (guard.error) return { error: guard.error };
  const supabase = await createClient();

  const { data: student, error: studentError } = await supabase
    .from('students')
    .select('id, first_name, last_name, intake_id, intake:intakes(name)')
    .eq('id', studentId)
    .single();

  if (studentError || !student) return { error: 'Student not found.' };

  const nextIntakeId = intakeId || null;
  if ((student.intake_id ?? null) === nextIntakeId) {
    if (!nextIntakeId) {
      const { error: clearError } = await supabase
        .from('student_intakes')
        .delete()
        .eq('student_id', studentId);
      if (clearError) {
        return { error: `Intake history could not be cleared: ${clearError.message}` };
      }
    }
    return { success: true };
  }

  const { error } = await supabase
    .from('students')
    .update({ intake_id: nextIntakeId })
    .eq('id', studentId);
  if (error) return { error: error.message };

  // Only one intake stays primary for the student.
  await supabase
    .from('student_intakes')
    .update({ is_primary: false })
    .eq('student_id', studentId);

  if (nextIntakeId) {
    const { error: junctionError } = await supabase
      .from('student_intakes')
      .upsert(
        {
          student_id: studentId,
          intake_id: nextIntakeId,
          is_primary: true,
        },
        { onConflict: 'student_id,intake_id' }
      );

    if (junctionError) {
      return { error: `Intake saved, but the intake history was not updated: ${junctionError.message}` };
    }
  } else {
    // Clearing the intake must remove stale history rows; otherwise intake
    // filters and reports keep showing the old intake.
    const { error: clearError } = await supabase
      .from('student_intakes')
      .delete()
      .eq('student_id', studentId);
    if (clearError) {
      return { error: `Intake cleared, but the intake history was not updated: ${clearError.message}` };
    }
  }

  const { data: nextIntake } = nextIntakeId
    ? await supabase.from('intakes').select('name').eq('id', nextIntakeId).maybeSingle()
    : { data: null };

  await logAudit({
    action: 'update',
    module: 'students',
    entityType: 'student',
    entityId: studentId,
    entityName: `${student.first_name} ${student.last_name}`,
    previousValue: {
      intake_id: student.intake_id,
      intake: (student.intake as { name?: string } | null)?.name ?? null,
    },
    newValue: { intake_id: nextIntakeId, intake: nextIntake?.name ?? null },
    details: `Intake changed to ${nextIntake?.name ?? 'none'}`,
  });

  revalidatePath('/dashboard/students');
  revalidatePath(`/dashboard/students/${studentId}`);
  revalidatePath('/dashboard/fees');
  revalidatePath('/dashboard/enrollments');
  revalidatePath('/dashboard/reports');
  revalidatePath('/student');

  return { success: true };
}

export async function deleteStudent(id: string) {
  const guard = await requireStudentStaff();
  if (guard.error) return { error: guard.error };
  const supabase = await createClient();

  // Get student details before deletion for audit log
  const { data: student, error: studentError } = await supabase
    .from('students')
    .select('id, first_name, last_name, student_number, admission_number')
    .eq('id', id)
    .single();

  if (studentError) return { error: studentError.message };

  const { data: paidFees, error: paidFeesError } = await supabase
    .from('fee_payments')
    .select('id')
    .eq('student_id', id)
    .gt('amount_paid', 0)
    .limit(1);

  if (paidFeesError) return { error: paidFeesError.message };
  if (paidFees?.length) {
    return {
      error:
        'Cannot delete a student with payment history. Set their status to Withdrawn instead — fees already paid are kept for records.',
    };
  }

  const { data: pendingSubmissions, error: pendingError } = await supabase
    .from('fee_payment_submissions')
    .select('id')
    .eq('student_id', id)
    .eq('status', 'pending')
    .limit(1);

  if (pendingError) return { error: pendingError.message };
  if (pendingSubmissions?.length) {
    return {
      error:
        'Cannot delete a student with pending fee payments. Reject or approve them first, or set status to Withdrawn.',
    };
  }

  const { error } = await supabase.from('students').delete().eq('id', id);
  if (error) return { error: error.message };

  revalidatePath('/dashboard/students');
  revalidatePath('/dashboard/fees');

  // Log audit action
  await logAudit({
    action: 'delete',
    module: 'students',
    entityType: 'student',
    entityId: id,
    entityName: `${student.first_name} ${student.last_name} (${student.admission_number ?? student.student_number})`,
    details: 'Student deleted',
    previousValue: student,
  });

  return { success: true };
}

/**
 * Permanently removes a student and everything linked to them.
 *
 * Deleting the students row cascades through enrollments, attendance, invoices,
 * payment submissions/items, discounts, intakes, programme history and payment
 * requests (all student-owned tables use ON DELETE CASCADE). The portal auth
 * user is removed separately because students.profile_id is ON DELETE SET NULL.
 */
export async function deleteStudentCompletely(id: string, confirmation: string) {
  const role = await getCurrentUserRole();
  if (role !== 'superadmin' && role !== 'admin' && role !== 'staff') {
    return { error: 'Only staff or administrators can permanently delete a student.' };
  }

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return { error: 'Permanent deletion is not configured on the server (service role key missing).' };
  }

  const { data: student, error: studentError } = await admin
    .from('students')
    .select('id, first_name, last_name, student_number, admission_number, email, profile_id')
    .eq('id', id)
    .maybeSingle();

  if (studentError) return { error: studentError.message };
  if (!student) return { error: 'Student not found. They may already have been deleted.' };

  const reference = String(student.admission_number || student.student_number || '').trim();
  if (!reference) {
    return { error: 'This student has no admission number, so deletion cannot be confirmed.' };
  }
  if (confirmation.trim().toUpperCase() !== reference.toUpperCase()) {
    return { error: `Type the admission number ${reference} exactly to confirm deletion.` };
  }

  // Capture a summary for the audit trail before the rows disappear.
  const [feesResult, enrollmentsResult, submissionsResult] = await Promise.all([
    admin.from('fee_payments').select('amount, amount_paid').eq('student_id', id),
    admin.from('enrollments').select('id', { count: 'exact', head: true }).eq('student_id', id),
    admin.from('fee_payment_submissions').select('id', { count: 'exact', head: true }).eq('student_id', id),
  ]);

  const fees = (feesResult.data ?? []) as Array<{ amount: number | string | null; amount_paid: number | string | null }>;
  const totalBilled = fees.reduce((sum, fee) => sum + Number(fee.amount ?? 0), 0);
  const totalPaid = fees.reduce((sum, fee) => sum + Number(fee.amount_paid ?? 0), 0);
  const invoiceCount = fees.length;
  const enrollmentCount = enrollmentsResult.count ?? 0;
  const submissionCount = submissionsResult.count ?? 0;

  const { error: deleteError } = await admin.from('students').delete().eq('id', id);
  if (deleteError) {
    return { error: `Failed to delete student: ${deleteError.message}` };
  }

  let portalAccountRemoved = false;
  let warning: string | undefined;

  if (student.profile_id) {
    const { data: linkedProfile } = await admin
      .from('profiles')
      .select('role')
      .eq('id', student.profile_id)
      .maybeSingle();

    if (linkedProfile && linkedProfile.role !== 'student') {
      warning =
        'The student record was deleted, but the linked portal profile is not a student account, so it was left untouched. Review it in Users & Roles.';
    } else {
      const { error: authError } = await admin.auth.admin.deleteUser(student.profile_id);

      if (!authError) {
        portalAccountRemoved = true;
      } else {
        const authStatus = (authError as { status?: number }).status;
        const authUserMissing = authStatus === 404 || /not found/i.test(authError.message);

        if (authUserMissing) {
          // Auth user is already gone; remove the leftover profile row if one remains.
          const { error: profileError } = await admin
            .from('profiles')
            .delete()
            .eq('id', student.profile_id);
          portalAccountRemoved = !profileError;
          if (profileError) {
            warning = 'The student record was deleted, but their leftover profile could not be removed.';
          }
        } else {
          console.warn('deleteStudentCompletely: failed to delete auth user:', authError.message);
          warning =
            'The student record and all academic/finance data were deleted, but their portal login could not be removed. Remove it from Users & Roles.';
        }
      }
    }
  }

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/students');
  revalidatePath(`/dashboard/students/${id}`);
  revalidatePath('/dashboard/enrollments');
  revalidatePath('/dashboard/deregistered-units');
  revalidatePath('/dashboard/attendance');
  revalidatePath('/dashboard/fees');
  revalidatePath('/dashboard/reports');
  revalidatePath('/student');

  // Log audit action
  await logAudit({
    action: 'delete',
    module: 'students',
    entityType: 'student',
    entityId: id,
    entityName: `${student.first_name} ${student.last_name} (${reference})`,
    details:
      `Permanently deleted student · ${invoiceCount} invoice(s) (billed KES ${totalBilled.toFixed(2)}, paid KES ${totalPaid.toFixed(2)}) · ` +
      `${enrollmentCount} enrollment(s) · ${submissionCount} payment submission(s) · ` +
      `portal account ${portalAccountRemoved ? 'removed' : 'not removed'}`,
    previousValue: {
      id,
      first_name: student.first_name,
      last_name: student.last_name,
      admission_number: student.admission_number,
      student_number: student.student_number,
      email: student.email,
      profile_id: student.profile_id,
      invoiceCount,
      totalBilled,
      totalPaid,
      enrollmentCount,
      submissionCount,
      portalAccountRemoved,
    },
    actorType: 'ADMIN',
  });

  return {
    success: true,
    name: `${student.first_name} ${student.last_name}`,
    reference,
    warning,
  };
}

/**
 * Permanently removes several students in one request.
 *
 * Each student goes through the same cleanup as deleteStudentCompletely, so a
 * failure on one record does not stop the rest. The caller must type DELETE to
 * confirm, because individual admission numbers cannot be entered for a batch.
 */
export async function deleteStudentsCompletely(ids: string[], confirmation: string) {
  const role = await getCurrentUserRole();
  if (role !== 'superadmin' && role !== 'admin' && role !== 'staff') {
    return { error: 'Only staff or administrators can permanently delete students.' };
  }

  const uniqueIds = Array.from(
    new Set(
      (Array.isArray(ids) ? ids : []).filter(
        (id): id is string => typeof id === 'string' && id.trim().length > 0,
      ),
    ),
  );

  if (uniqueIds.length === 0) {
    return { error: 'Select at least one student to delete.' };
  }
  if (uniqueIds.length > 200) {
    return { error: 'You can delete at most 200 students at a time.' };
  }
  if (confirmation.trim().toUpperCase() !== 'DELETE') {
    return { error: 'Type DELETE to confirm the bulk deletion.' };
  }

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return { error: 'Permanent deletion is not configured on the server (service role key missing).' };
  }

  const { data: students, error: studentsError } = await admin
    .from('students')
    .select('id, first_name, last_name, admission_number, student_number')
    .in('id', uniqueIds);

  if (studentsError) return { error: studentsError.message };

  const found = new Map(
    (students ?? []).map((student) => [student.id, student] as const),
  );

  const failed: Array<{ id: string; name: string; error: string }> = [];
  let deleted = 0;
  let warnings = 0;

  for (const id of uniqueIds) {
    const student = found.get(id);
    if (!student) {
      failed.push({ id, name: id, error: 'Student not found. They may already have been deleted.' });
      continue;
    }

    const name =
      `${student.first_name ?? ''} ${student.last_name ?? ''}`.trim() || id;
    const reference = String(student.admission_number || student.student_number || '').trim();

    if (!reference) {
      failed.push({ id, name, error: 'This student has no admission number, so deletion cannot be confirmed.' });
      continue;
    }

    try {
      const result = await deleteStudentCompletely(id, reference);
      if ('error' in result && result.error) {
        failed.push({ id, name, error: result.error });
        continue;
      }
      deleted += 1;
      if ('warning' in result && result.warning) warnings += 1;
    } catch (error) {
      failed.push({
        id,
        name,
        error: error instanceof Error ? error.message : 'Unexpected error while deleting.',
      });
    }
  }

  return {
    success: true as const,
    deleted,
    failed,
    warnings,
  };
}

export async function generateStudentLoginDetails(studentId: string) {
  const guard = await requireStudentStaff();
  if (guard.error) return { error: guard.error };
  const supabase = await createClient();
  const admin = createAdminClient();

  // Get student details
  const { data: student, error: studentError } = await supabase
    .from('students')
    .select('id, admission_number, first_name, last_name, email, phone, profile_id')
    .eq('id', studentId)
    .single();

  if (studentError || !student) {
    return { error: 'Student not found.' };
  }

  if (!student.profile_id) {
    return { error: 'Student does not have a portal account.' };
  }

  // Generate new temporary password
  const temporaryPassword = generateTemporaryPassword();

  // Update auth user password
  const { error: authError } = await ((admin as any).auth.admin).updateUserById(student.profile_id, {
    password: temporaryPassword,
  });

  if (authError) {
    return { error: 'Failed to update password: ' + authError.message };
  }

  // Set must_change_password to true
  const { error: profileError } = await supabase
    .from('profiles')
    .update({ must_change_password: true, updated_at: new Date().toISOString() })
    .eq('id', student.profile_id);

  if (profileError) {
    console.error('Failed to set must_change_password:', profileError);
  }

  revalidatePath('/dashboard/students');

  return {
    success: true,
    admissionNumber: student.admission_number,
    email: student.email,
    temporaryPassword,
    phone: student.phone,
    firstName: student.first_name,
    lastName: student.last_name,
  };
}
