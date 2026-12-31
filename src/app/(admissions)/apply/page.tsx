import { ApplicationWizard } from '@/components/admissions/application-wizard';
import {
  getPublicIntakes,
  getPublicProgrammeUnits,
  getPublicProgrammes,
  getPublicRetakeFeePerUnit,
} from '@/lib/admissions';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Apply online | VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED',
};

export default async function ApplyPage({
  searchParams,
}: {
  searchParams: Promise<{ programme?: string }>;
}) {
  const { programme } = await searchParams;
  const [programs, intakes, retakeFeePerUnit] = await Promise.all([
    getPublicProgrammes(),
    getPublicIntakes(),
    getPublicRetakeFeePerUnit(),
  ]);
  const programmeUnits = await getPublicProgrammeUnits(programs.map((program) => program.id));

  return (
    <>
      <section className="bg-primary py-12 text-white">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Admissions</p>
          <h1 className="mt-3 text-3xl font-bold sm:text-4xl">Apply online</h1>
          <p className="mt-3 max-w-2xl text-slate-200">
            Complete the form below. First-time applicants pay a one-time KSh 500 admission fee
            and receive their admission letter and student account access once payment is
            confirmed. Retake applicants pay no admission fee and upload their result slip for
            admissions review before admission.
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:py-14">
        {programs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-10 text-center text-sm text-slate-600">
            Applications are temporarily unavailable while programmes are being updated. Please
            contact the admissions office.
          </div>
        ) : (
          <ApplicationWizard
            programs={programs}
            intakes={intakes}
            programmeUnits={programmeUnits}
            retakeFeePerUnit={retakeFeePerUnit}
            initialProgrammeId={programme}
          />
        )}

        <p className="mt-8 text-center text-xs text-slate-500">
          Your information is used only to process your application and is handled securely.
        </p>
      </section>
    </>
  );
}
