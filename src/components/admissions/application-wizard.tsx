'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, ArrowLeft, ArrowRight, Check, Loader2, Upload, X } from 'lucide-react';
import { submitAdmissionApplication, type AdmissionFormInput } from '@/app/actions/admissions';
import {
  ADMISSION_FEE,
  ADMISSION_RESULT_SLIP_MAX_BYTES,
  ADMISSION_RESULT_SLIP_TYPES,
  type AdmissionUnitOption,
} from '@/lib/admissions-constants';
import { formatCurrency, cn } from '@/lib/utils';
import type { Intake, Program } from '@/lib/types';

const steps = ['Programme', 'Personal', 'Contact', 'Education', 'Review'];

const emptyForm: AdmissionFormInput = {
  firstName: '',
  middleName: '',
  lastName: '',
  email: '',
  phone: '',
  gender: '',
  dateOfBirth: '',
  nationality: 'Kenyan',
  idNumber: '',
  county: '',
  town: '',
  address: '',
  educationLevel: '',
  educationInstitution: '',
  educationYear: '',
  educationGrade: '',
  programId: '',
  intakeId: '',
  studyMode: 'Online',
  personalStatement: '',
  unitIds: [],
};

type FormState = AdmissionFormInput;

function Field({
  label,
  error,
  children,
  hint,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <div className="space-y-1.5">
      <label className="block text-sm font-medium text-slate-700">{label}</label>
      {children}
      {hint && !error && <p className="text-xs text-slate-500">{hint}</p>}
      {error && <p className="text-xs font-medium text-red-600">{error}</p>}
    </div>
  );
}

const inputClass =
  'w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20';

const selectClass =
  'w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20';

export function ApplicationWizard({
  programs,
  intakes,
  programmeUnits,
  retakeFeePerUnit,
  initialProgrammeId,
}: {
  programs: Program[];
  intakes: Intake[];
  programmeUnits: Record<string, AdmissionUnitOption[]>;
  retakeFeePerUnit: number;
  initialProgrammeId?: string;
}) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<FormState>({
    ...emptyForm,
    programId: initialProgrammeId && programs.some((p) => p.id === initialProgrammeId) ? initialProgrammeId : '',
    intakeId: intakes.find((intake) => intake.is_current)?.id ?? '',
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [existingApplicationNumber, setExistingApplicationNumber] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [consent, setConsent] = useState(false);
  const [resultSlipFile, setResultSlipFile] = useState<File | null>(null);
  const [resultSlipInputVersion, setResultSlipInputVersion] = useState(0);

  const selectedProgram = useMemo(
    () => programs.find((program) => program.id === form.programId) ?? null,
    [programs, form.programId]
  );
  const selectedIntake = useMemo(
    () => intakes.find((intake) => intake.id === form.intakeId) ?? null,
    [intakes, form.intakeId]
  );
  const availableUnits = useMemo(
    () => (selectedProgram ? programmeUnits[selectedProgram.id] ?? [] : []),
    [programmeUnits, selectedProgram]
  );
  const chosenUnits = useMemo(
    () => availableUnits.filter((unit) => (form.unitIds ?? []).includes(unit.id)),
    [availableUnits, form.unitIds]
  );
  const allUnitsChosen =
    availableUnits.length > 0 && chosenUnits.length === availableUnits.length;

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setFieldErrors((current) => {
      if (!current[key as string]) return current;
      const next = { ...current };
      delete next[key as string];
      return next;
    });
    setError(null);
  }

  function selectApplicantType(value: 'first_time' | 'retake') {
    update('applicantType', value);
    if (value === 'first_time' && resultSlipFile) {
      setResultSlipFile(null);
      setResultSlipInputVersion((current) => current + 1);
    }
  }

  function chooseResultSlip(file: File | null) {
    if (!file) {
      setResultSlipFile(null);
      return;
    }
    setResultSlipFile(file);
    setFieldErrors((current) => {
      if (!current.resultSlip) return current;
      const next = { ...current };
      delete next.resultSlip;
      return next;
    });
    setError(null);
  }

  function validateResultSlipFile(file: File | null): string | null {
    if (!file) return 'Upload your result slip to continue with a retake application.';
    if (!(ADMISSION_RESULT_SLIP_TYPES as readonly string[]).includes(file.type)) {
      return 'Result slip must be a JPG, PNG, WebP image or a PDF file.';
    }
    if (file.size <= 0) return 'The selected result slip file is empty.';
    if (file.size > ADMISSION_RESULT_SLIP_MAX_BYTES) return 'Result slip must be 4 MB or smaller.';
    return null;
  }

  function selectProgramme(programId: string) {
    setForm((current) => ({ ...current, programId, unitIds: [] }));
    setFieldErrors((current) => {
      const next = { ...current };
      delete next.programId;
      delete next.unitIds;
      return next;
    });
    setError(null);
  }

  function toggleUnit(unitId: string) {
    setForm((current) => {
      const currentIds = current.unitIds ?? [];
      return {
        ...current,
        unitIds: currentIds.includes(unitId)
          ? currentIds.filter((id) => id !== unitId)
          : [...currentIds, unitId],
      };
    });
    setFieldErrors((current) => {
      if (!current.unitIds) return current;
      const next = { ...current };
      delete next.unitIds;
      return next;
    });
    setError(null);
  }

  function toggleAllUnits() {
    setForm((current) => ({
      ...current,
      unitIds: allUnitsChosen ? [] : availableUnits.map((unit) => unit.id),
    }));
    setFieldErrors((current) => {
      if (!current.unitIds) return current;
      const next = { ...current };
      delete next.unitIds;
      return next;
    });
    setError(null);
  }

  function validate(currentStep: number) {
    const errors: Record<string, string> = {};

    if (currentStep === 0) {
      if (!form.applicantType) {
        errors.applicantType = 'Select whether you are applying for the first time or retaking a unit.';
      }
      if (form.applicantType === 'retake') {
        const slipError = validateResultSlipFile(resultSlipFile);
        if (slipError) errors.resultSlip = slipError;
      }
      if (!form.programId) {
        errors.programId = 'Choose the programme you want to apply for.';
      } else if (availableUnits.length > 0 && (form.unitIds ?? []).length === 0) {
        errors.unitIds = 'Select at least one unit you wish to enroll in.';
      }
    }

    if (currentStep === 1) {
      if (!form.firstName.trim()) errors.firstName = 'Enter your first name.';
      if (!form.lastName.trim()) errors.lastName = 'Enter your last name.';
      if (form.dateOfBirth) {
        const dob = new Date(form.dateOfBirth);
        if (Number.isNaN(dob.getTime()) || dob > new Date()) {
          errors.dateOfBirth = 'Enter a valid date of birth.';
        }
      }
    }

    if (currentStep === 2) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim())) {
        errors.email = 'Enter a valid email address.';
      }
      const digits = form.phone.replace(/\D/g, '');
      if (digits.length < 9) {
        errors.phone = 'Enter a valid Kenyan mobile number (e.g. 0712 345 678).';
      }
    }

    if (currentStep === 3) {
      if (!form.educationLevel) {
        errors.educationLevel = 'Select your highest level of education.';
      }
    }

    if (currentStep === 4 && !consent) {
      errors.consent = 'Please confirm that the information provided is accurate.';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  function goNext() {
    setError(null);
    if (!validate(step)) return;
    if (step < steps.length - 1) {
      setStep((current) => current + 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function goBack() {
    setError(null);
    if (step > 0) {
      setStep((current) => current - 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  async function handleSubmit() {
    if (!validate(4)) return;
    setSubmitting(true);
    setError(null);
    setExistingApplicationNumber(null);

    try {
      const result = await submitAdmissionApplication({
        ...form,
        resultSlip: form.applicantType === 'retake' ? resultSlipFile ?? undefined : undefined,
      });
      if ('error' in result && result.error) {
        setError(result.error);
        if ('existingApplicationNumber' in result && result.existingApplicationNumber) {
          setExistingApplicationNumber(result.existingApplicationNumber);
        }
        setSubmitting(false);
        return;
      }

      if ('applicationNumber' in result && result.applicationNumber) {
        const token = 'token' in result ? result.token : '';
        const query = `t=${encodeURIComponent(token ?? '')}`;
        const requiresReview =
          'requiresReview' in result && Boolean(result.requiresReview);
        router.push(
          `/apply/${encodeURIComponent(result.applicationNumber)}${
            requiresReview ? '' : '/pay'
          }?${query}`
        );
        return;
      }

      setError('Something went wrong. Please try again.');
    } catch {
      setError('We could not submit your application. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[240px_1fr]">
      {/* Progress */}
      <aside className="lg:sticky lg:top-24 lg:self-start">
        <ol className="hidden space-y-1 lg:block">
          {steps.map((label, index) => {
            const done = index < step;
            const active = index === step;
            return (
              <li key={label}>
                <button
                  type="button"
                  onClick={() => {
                    if (index < step) {
                      setStep(index);
                      setError(null);
                    }
                  }}
                  disabled={index > step}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors',
                    active && 'bg-primary/5 text-primary',
                    done && 'text-slate-700 hover:bg-slate-50',
                    !done && !active && 'text-slate-400'
                  )}
                >
                  <span
                    className={cn(
                      'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                      active && 'bg-primary text-white',
                      done && 'bg-emerald-100 text-emerald-700',
                      !done && !active && 'bg-slate-100 text-slate-400'
                    )}
                  >
                    {done ? <Check className="h-3.5 w-3.5" /> : index + 1}
                  </span>
                  {label}
                </button>
              </li>
            );
          })}
        </ol>

        <div className="mb-6 lg:hidden">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>
              Step {step + 1} of {steps.length}
            </span>
            <span>{steps[step]}</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-accent transition-all"
              style={{ width: `${((step + 1) / steps.length) * 100}%` }}
            />
          </div>
        </div>
      </aside>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        {error && (
          <div className="mb-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <p className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {error}
                {existingApplicationNumber && (
                  <>
                    {' '}
                    <Link
                      href={`/track?email=${encodeURIComponent(form.email)}&phone=${encodeURIComponent(form.phone)}`}
                      className="font-semibold underline"
                    >
                      Track it now
                    </Link>
                    .
                  </>
                )}
              </span>
            </p>
          </div>
        )}

        {step === 0 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Choose your programme</h2>
              <p className="mt-1 text-sm text-slate-600">
                Select the programme and intake you want to join.
              </p>
            </div>

            <Field label="Application type" error={fieldErrors.applicantType}>
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  {
                    value: 'first_time' as const,
                    title: 'First time',
                    description: `I am applying to study this programme for the first time. A one-time ${formatCurrency(ADMISSION_FEE)} admission fee applies.`,
                  },
                  {
                    value: 'retake' as const,
                    title: 'Retake',
                    description: 'I am retaking a unit I previously attempted. No admission fee applies.',
                  },
                ].map((option) => {
                  const checked = form.applicantType === option.value;
                  return (
                    <label
                      key={option.value}
                      className={cn(
                        'flex cursor-pointer items-start gap-3 rounded-lg border p-4 text-sm transition-colors',
                        checked
                          ? 'border-primary/50 bg-primary/5'
                          : 'border-slate-200 hover:bg-slate-50'
                      )}
                    >
                      <input
                        type="radio"
                        name="applicantType"
                        value={option.value}
                        checked={checked}
                        onChange={() => selectApplicantType(option.value)}
                        className="mt-0.5 h-4 w-4 border-slate-300 text-primary focus:ring-primary"
                      />
                      <span className="min-w-0">
                        <span className="block font-semibold text-slate-900">{option.title}</span>
                        <span className="mt-0.5 block text-xs leading-relaxed text-slate-600">
                          {option.description}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </Field>

            {form.applicantType === 'retake' && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
                <p className="text-sm font-semibold text-slate-900">Upload your result slip</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Retake applications are reviewed by the admissions office before admission. Upload
                  a clear photo or PDF of your result slip showing the unit(s) you previously
                  attempted. Accepted formats: JPG, PNG, WebP or PDF, up to 4 MB.
                </p>
                <div className="mt-3">
                  <Field label="Result slip" error={fieldErrors.resultSlip}>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <label
                        htmlFor="retake-result-slip"
                        className="inline-flex w-fit cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:border-primary hover:text-primary"
                      >
                        <Upload className="h-4 w-4" />
                        {resultSlipFile ? 'Choose a different file' : 'Choose result slip file'}
                      </label>
                      <input
                        key={resultSlipInputVersion}
                        id="retake-result-slip"
                        type="file"
                        accept="image/jpeg,image/png,image/webp,application/pdf"
                        onChange={(event) => chooseResultSlip(event.target.files?.[0] ?? null)}
                        className="sr-only"
                      />
                      {resultSlipFile && (
                        <div className="flex min-w-0 items-center gap-2 rounded-lg bg-white px-3 py-2 text-xs text-slate-700 ring-1 ring-slate-200">
                          <span className="truncate font-medium">{resultSlipFile.name}</span>
                          <span className="shrink-0 text-slate-400">
                            {(resultSlipFile.size / 1024).toFixed(0)} KB
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setResultSlipFile(null);
                              setResultSlipInputVersion((current) => current + 1);
                            }}
                            aria-label="Remove selected result slip"
                            className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </Field>
                </div>
              </div>
            )}

            <Field label="Programme" error={fieldErrors.programId}>
              <select
                value={form.programId}
                onChange={(event) => selectProgramme(event.target.value)}
                className={selectClass}
              >
                <option value="">Select a programme</option>
                {programs.map((program) => (
                  <option key={program.id} value={program.id}>
                    {program.name} ({program.code})
                  </option>
                ))}
              </select>
            </Field>

            {selectedProgram && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
                <p className="font-semibold text-slate-900">{selectedProgram.name}</p>
                <p className="mt-1">
                  Duration: {selectedProgram.duration_months} months ·{' '}
                  {form.applicantType === 'retake' ? (
                    <>Retake fee: {formatCurrency(retakeFeePerUnit)} per unit</>
                  ) : (
                    <>Tuition: {formatCurrency(selectedProgram.tuition_fee)}</>
                  )}
                </p>
                {selectedProgram.description && (
                  <p className="mt-2 leading-relaxed">{selectedProgram.description}</p>
                )}
              </div>
            )}

            <Field label="Preferred intake" hint="Optional — we will place you in the next available intake.">
              <select
                value={form.intakeId}
                onChange={(event) => update('intakeId', event.target.value)}
                className={selectClass}
              >
                <option value="">Next available intake</option>
                {intakes.map((intake) => (
                  <option key={intake.id} value={intake.id}>
                    {intake.name}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Study mode">
              <select
                value={form.studyMode}
                onChange={(event) => update('studyMode', event.target.value)}
                className={selectClass}
              >
                <option value="Online">Online</option>
                <option value="Online - Evening">Online (evening)</option>
                <option value="Online - Weekend">Online (weekend)</option>
              </select>
            </Field>

            {selectedProgram && (
              <div className="rounded-xl border border-slate-200 p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      Units you wish to enroll in
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {availableUnits.length > 0
                        ? `Select the Semester ${availableUnits[0].semester} units for this programme.`
                        : 'The unit list for this programme is being finalised.'}
                    </p>
                  </div>
                  {availableUnits.length > 1 && (
                    <button
                      type="button"
                      onClick={toggleAllUnits}
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      {allUnitsChosen ? 'Clear all' : 'Select all'}
                    </button>
                  )}
                </div>

                {availableUnits.length > 0 ? (
                  <div className="mt-4 grid gap-2 sm:grid-cols-2">
                    {availableUnits.map((unit) => {
                      const checked = (form.unitIds ?? []).includes(unit.id);
                      return (
                        <label
                          key={unit.id}
                          className={cn(
                            'flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm transition-colors',
                            checked
                              ? 'border-primary/40 bg-primary/5'
                              : 'border-slate-200 hover:bg-slate-50'
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleUnit(unit.id)}
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary"
                          />
                          <span className="min-w-0">
                            <span className="font-semibold text-slate-900">{unit.code}</span>
                            <span className="block text-slate-600">{unit.name}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                    You can still submit your application. The admissions office will confirm your
                    units and help you register before classes begin.
                  </p>
                )}

                {fieldErrors.unitIds && (
                  <p className="mt-2 text-xs font-medium text-red-600">{fieldErrors.unitIds}</p>
                )}
              </div>
            )}
          </div>
        )}

        {step === 1 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Personal details</h2>
              <p className="mt-1 text-sm text-slate-600">
                Use the names exactly as they appear on your national ID or passport.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="First name" error={fieldErrors.firstName}>
                <input
                  value={form.firstName}
                  onChange={(event) => update('firstName', event.target.value)}
                  className={inputClass}
                  autoComplete="given-name"
                />
              </Field>
              <Field label="Middle name">
                <input
                  value={form.middleName ?? ''}
                  onChange={(event) => update('middleName', event.target.value)}
                  className={inputClass}
                  autoComplete="additional-name"
                />
              </Field>
              <Field label="Last name" error={fieldErrors.lastName}>
                <input
                  value={form.lastName}
                  onChange={(event) => update('lastName', event.target.value)}
                  className={inputClass}
                  autoComplete="family-name"
                />
              </Field>
              <Field label="Gender">
                <select
                  value={form.gender ?? ''}
                  onChange={(event) => update('gender', event.target.value)}
                  className={selectClass}
                >
                  <option value="">Prefer not to say</option>
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                </select>
              </Field>
              <Field label="Date of birth" error={fieldErrors.dateOfBirth}>
                <input
                  type="date"
                  value={form.dateOfBirth ?? ''}
                  onChange={(event) => update('dateOfBirth', event.target.value)}
                  className={inputClass}
                />
              </Field>
              <Field label="Nationality">
                <input
                  value={form.nationality ?? ''}
                  onChange={(event) => update('nationality', event.target.value)}
                  className={inputClass}
                />
              </Field>
              <div className="sm:col-span-2">
                <Field label="National ID / Passport number" hint="Optional, but helps us process your admission faster.">
                  <input
                    value={form.idNumber ?? ''}
                    onChange={(event) => update('idNumber', event.target.value)}
                    className={inputClass}
                  />
                </Field>
              </div>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Contact details</h2>
              <p className="mt-1 text-sm text-slate-600">
                We use these details to send your admission letter and account updates.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Email address" error={fieldErrors.email}>
                <input
                  type="email"
                  value={form.email}
                  onChange={(event) => update('email', event.target.value)}
                  className={inputClass}
                  autoComplete="email"
                  placeholder="you@example.com"
                />
              </Field>
              <Field label="Mobile number" error={fieldErrors.phone} hint="We use this number to contact you about your application.">
                <input
                  type="tel"
                  value={form.phone}
                  onChange={(event) => update('phone', event.target.value)}
                  className={inputClass}
                  autoComplete="tel"
                  placeholder="0712 345 678"
                />
              </Field>
              <Field label="County">
                <input
                  value={form.county ?? ''}
                  onChange={(event) => update('county', event.target.value)}
                  className={inputClass}
                />
              </Field>
              <Field label="Town / City">
                <input
                  value={form.town ?? ''}
                  onChange={(event) => update('town', event.target.value)}
                  className={inputClass}
                />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Postal / physical address" hint="Optional">
                  <input
                    value={form.address ?? ''}
                    onChange={(event) => update('address', event.target.value)}
                    className={inputClass}
                  />
                </Field>
              </div>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Academic background</h2>
              <p className="mt-1 text-sm text-slate-600">
                Tell us about your highest qualification so far.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Highest level of education" error={fieldErrors.educationLevel}>
                <select
                  value={form.educationLevel ?? ''}
                  onChange={(event) => update('educationLevel', event.target.value)}
                  className={selectClass}
                >
                  <option value="">Select level</option>
                  <option value="KCSE / Secondary">KCSE / Secondary</option>
                  <option value="Certificate">Certificate</option>
                  <option value="Diploma">Diploma</option>
                  <option value="Bachelor's degree">Bachelor&apos;s degree</option>
                  <option value="Master's degree">Master&apos;s degree</option>
                  <option value="Other">Other</option>
                </select>
              </Field>
              <Field label="Institution attended" hint="Optional">
                <input
                  value={form.educationInstitution ?? ''}
                  onChange={(event) => update('educationInstitution', event.target.value)}
                  className={inputClass}
                />
              </Field>
              <Field label="Year completed" hint="Optional">
                <input
                  value={form.educationYear ?? ''}
                  onChange={(event) => update('educationYear', event.target.value)}
                  className={inputClass}
                  placeholder="e.g. 2023"
                />
              </Field>
              <Field label="Grade / class" hint="Optional">
                <input
                  value={form.educationGrade ?? ''}
                  onChange={(event) => update('educationGrade', event.target.value)}
                  className={inputClass}
                  placeholder="e.g. B, Credit, Second Class"
                />
              </Field>
              <div className="sm:col-span-2">
                <Field
                  label="Why do you want to study this programme?"
                  hint="Optional — a short statement helps us support you better."
                >
                  <textarea
                    value={form.personalStatement ?? ''}
                    onChange={(event) => update('personalStatement', event.target.value)}
                    rows={4}
                    className={inputClass}
                    maxLength={1000}
                  />
                </Field>
              </div>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Review and submit</h2>
              <p className="mt-1 text-sm text-slate-600">
                {form.applicantType === 'retake'
                  ? 'Check your details. Your retake application and result slip will be reviewed by the admissions office before admission.'
                  : `Check your details. First-time applicants pay a one-time ${formatCurrency(ADMISSION_FEE)} admission fee on the next step; your admission letter is issued as soon as payment is confirmed.`}
              </p>
            </div>

            <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {[
                ['Application type', form.applicantType === 'retake' ? 'Retake' : 'First time'],
                ['Programme', selectedProgram?.name ?? '—'],
                ['Programme code', selectedProgram?.code ?? '—'],
                ['Intake', selectedIntake?.name ?? 'Next available intake'],
                ['Study mode', form.studyMode ?? 'Online'],
                ['Full name', `${form.firstName} ${form.middleName ?? ''} ${form.lastName}`.replace(/\s+/g, ' ').trim()],
                ['Email', form.email],
                ['Phone', form.phone],
                ['County / town', [form.county, form.town].filter(Boolean).join(', ') || '—'],
                ['Education', [form.educationLevel, form.educationInstitution, form.educationYear].filter(Boolean).join(' · ') || '—'],
              ].map(([label, value]) => (
                <div key={label} className="flex flex-col gap-1 px-4 py-3 text-sm sm:flex-row sm:justify-between">
                  <dt className="text-slate-500">{label}</dt>
                  <dd className="font-medium text-slate-900 sm:text-right">{value}</dd>
                </div>
              ))}
            </dl>

            <div className="rounded-xl border border-slate-200 p-4">
              <p className="text-sm font-semibold text-slate-900">Units you plan to enroll in</p>
              {chosenUnits.length > 0 ? (
                <ul className="mt-2 flex flex-wrap gap-2">
                  {chosenUnits.map((unit) => (
                    <li
                      key={unit.id}
                      className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700"
                    >
                      <span className="font-semibold">{unit.code}</span> · {unit.name}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-sm text-slate-500">
                  No units selected — the admissions office will confirm them with you.
                </p>
              )}
            </div>

            {form.applicantType === 'retake' ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                <p className="font-semibold">Retake application — result slip required</p>
                <p className="mt-1">
                  No admission/application fee applies and no payment is required to submit this
                  retake application. The admissions office will verify your uploaded result slip
                  (
                  <span className="font-medium">{resultSlipFile?.name ?? 'no file selected'}</span>
                  ) and either approve or decline your application. If approved, your admission
                  letter is issued and retake units are billed at{' '}
                  {formatCurrency(retakeFeePerUnit)} per unit
                  {chosenUnits.length > 0
                    ? ` — ${chosenUnits.length} selected unit${
                        chosenUnits.length === 1 ? '' : 's'
                      } = ${formatCurrency(retakeFeePerUnit * chosenUnits.length)}`
                    : ''}{' '}
                  once your account is set up.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-accent/40 bg-accent-light p-4 text-sm text-slate-700">
                <p className="font-semibold text-slate-900">
                  {formatCurrency(ADMISSION_FEE)} admission fee — payable after you submit
                </p>
                <p className="mt-1">
                  First-time applicants pay a one-time, non-refundable{' '}
                  {formatCurrency(ADMISSION_FEE)} admission/application fee. Your admission letter is
                  issued once the payment is confirmed, and you can then create your student account.
                  Tuition is separate and billed per semester for the units you register in.
                </p>
              </div>
            )}

            <label className="flex items-start gap-3 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={consent}
                onChange={(event) => {
                  setConsent(event.target.checked);
                  setFieldErrors((current) => {
                    const next = { ...current };
                    delete next.consent;
                    return next;
                  });
                }}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary"
              />
              <span>
                I confirm that the information I have provided is accurate and complete, and I agree
                to the admission terms.
              </span>
            </label>
            {fieldErrors.consent && (
              <p className="text-xs font-medium text-red-600">{fieldErrors.consent}</p>
            )}
          </div>
        )}

        <div className="mt-8 flex flex-col-reverse gap-3 border-t border-slate-100 pt-6 sm:flex-row sm:items-center sm:justify-between">
          {step > 0 ? (
            <button
              type="button"
              onClick={goBack}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-4 w-4" />
              Back
            </button>
          ) : (
            <Link href="/" className="text-sm font-medium text-slate-500 hover:text-slate-800">
              Cancel
            </Link>
          )}

          {step < steps.length - 1 ? (
            <button
              type="button"
              onClick={goNext}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-6 py-2.5 text-sm font-semibold text-white hover:bg-primary-hover"
            >
              Continue
              <ArrowRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSubmit}
              disabled={submitting}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-6 py-2.5 text-sm font-bold text-primary hover:bg-accent-hover disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Submitting…
                </>
              ) : (
                <>
                  Submit application
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
