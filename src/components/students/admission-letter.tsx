'use client';

import { useState, useEffect } from 'react';
import Image from 'next/image';
import { Button } from '@/components/ui/button';
import { Mail, MessageCircle } from 'lucide-react';
import { formatDate, formatCurrency } from '@/lib/utils';
import type { Student } from '@/lib/types';
import { DocumentPdfButton } from '@/components/fees/fee-pdf-button';
import { ADMISSION_FEE } from '@/lib/admissions-constants';
import { AdmissionStamp } from './admission-stamp';

interface AdmissionLetterUnit {
  id?: string;
  code: string;
  name: string;
  unit_fee?: number | null;
  semester?: number | null;
}

interface AdmissionLetterProps {
  student: Student;
  enrollments?: any[];
  /** Units chosen during application, used until actual enrollments exist. */
  units?: AdmissionLetterUnit[];
  /** Admission/application fee shown as already paid. */
  admissionFee?: number;
}

export function AdmissionLetter({
  student,
  enrollments: initialEnrollments = [],
  units,
  admissionFee = ADMISSION_FEE,
}: AdmissionLetterProps) {
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [isSendingWhatsApp, setIsSendingWhatsApp] = useState(false);
  const [enrollments, setEnrollments] = useState<any[]>(initialEnrollments);

  const admissionNumber = student.admission_number || student.student_number || '—';
  const program = student.program as { name: string; code: string; description: string; duration_months: number; department?: string; tuition_fee: number } | null;
  const intake = student.intake as { name: string; code: string } | null;

  // Update enrollments when prop changes
  useEffect(() => {
    setEnrollments(initialEnrollments);
  }, [initialEnrollments]);

  // Institution details
  const institution = {
    name: 'VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED',
    tagline: 'Online College',
    address: 'Main Campus',
    city: 'Nairobi',
    country: 'Kenya',
    phone: '+254 711 552570',
    email: 'info@excellenceonlinecollege.com',
    website: 'www.excellenceonlinecollege.com',
  };

  const department = program?.department || 'Business & ICT';
  const campus = institution.address;
  const modeOfStudy = 'Online';
  const academicYear = '2026/2027';

  // Units and fees. Actual enrollments win once the student has registered;
  // otherwise show the units chosen on the application.
  const unitRows =
    enrollments.length > 0
      ? enrollments
          .filter((enrollment) => enrollment?.course?.name)
          .map((enrollment) => ({
            id: String(enrollment.course?.id ?? enrollment.id ?? enrollment.course?.code ?? ''),
            code: String(enrollment.course?.code ?? ''),
            name: String(enrollment.course.name),
            unitFee: Number(enrollment.course?.unit_fee ?? 0),
          }))
      : (units ?? []).map((unit) => ({
          id: String(unit.id ?? unit.code),
          code: unit.code,
          name: unit.name,
          unitFee: Number(unit.unit_fee ?? 0),
        }));

  const unitFees = unitRows.reduce((sum, unit) => sum + unit.unitFee, 0);
  const tuitionFee = Number(program?.tuition_fee ?? 0);
  const totalFees = tuitionFee + unitFees;
  const admissionFeeAmount = Number.isFinite(admissionFee) ? admissionFee : ADMISSION_FEE;

  // Generate dynamic document title for print/PDF filename
  const documentTitle = `Admission Letter - ${student.first_name} ${student.last_name} - ${admissionNumber}`;

  // Fixed letter date: the date this admission letter was generated. Never resolves to "today".
  const letterDate = student.enrollment_date || student.created_at;

  // Error handling for missing critical data
  if (!student || !student.first_name || !student.last_name) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-6 text-center">
        <p className="text-red-900 font-semibold">Unable to display admission letter</p>
        <p className="text-red-700 text-sm mt-1">Student information is incomplete. Please contact the administrator.</p>
      </div>
    );
  }

  const handleSendEmail = async () => {
    setIsSendingEmail(true);
    try {
      // Create mailto link with pre-filled subject
      const subject = encodeURIComponent(`Admission Letter - ${admissionNumber}`);
      const body = encodeURIComponent(
        `Dear ${student.first_name} ${student.last_name},\n\n` +
        `Congratulations on your admission to VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED!\n\n` +
        `Your admission number is: ${admissionNumber}\n` +
        `Programme: ${program?.name}\n\n` +
        `Please find your admission letter attached.\n\n` +
        `Best regards,\n` +
        `Admissions Office\n` +
        `VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED`
      );
      
      window.location.href = `mailto:${student.email}?subject=${subject}&body=${body}`;
    } catch (error) {
      console.error('Error sending email:', error);
      alert('Failed to send email. Please try again.');
    } finally {
      setIsSendingEmail(false);
    }
  };

  const handleSendWhatsApp = async () => {
    setIsSendingWhatsApp(true);
    try {
      const message = encodeURIComponent(
        `Dear ${student.first_name} ${student.last_name},\n\n` +
        `Congratulations on your admission to VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED!\n\n` +
        `🎓 Admission Number: ${admissionNumber}\n` +
        `📚 Programme: ${program?.name}\n` +
        `📅 Intake: ${intake?.name}\n\n` +
        `Your admission letter has been generated. Please check your email or contact the admissions office.\n\n` +
        `VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED\n` +
        `📞 ${institution.phone}`
      );
      
      const phone = student.phone?.replace(/\D/g, ''); // Remove non-digits
      if (phone) {
        window.open(`https://wa.me/${phone}?text=${message}`, '_blank');
      } else {
        alert('Student phone number not available. Please add phone number to send via WhatsApp.');
      }
    } catch (error) {
      console.error('Error sending WhatsApp:', error);
      alert('Failed to send WhatsApp message. Please try again.');
    } finally {
      setIsSendingWhatsApp(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3 no-print">
        <DocumentPdfButton documentTitle={documentTitle} />
        <Button onClick={handleSendEmail} variant="secondary" disabled={isSendingEmail}>
          <Mail className="h-4 w-4 mr-2" />
          {isSendingEmail ? 'Opening...' : 'Send Email'}
        </Button>
        <Button onClick={handleSendWhatsApp} variant="secondary" disabled={isSendingWhatsApp}>
          <MessageCircle className="h-4 w-4 mr-2" />
          {isSendingWhatsApp ? 'Opening...' : 'Send WhatsApp'}
        </Button>
      </div>

      {/* Print-friendly admission letter */}
      <div className="bg-slate-100 p-6 print:bg-white print:p-0">
        <div id="admission-letter" className="print-document mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-8 shadow-sm print:rounded-none print:border-0 print:p-0 print:shadow-none">
          {/* Header with Logo */}
          <div className="text-center mb-3 border-b-2 border-slate-900 pb-2">
            <div className="flex justify-center mb-1">
              <Image
                src="/logo-emblem.png"
                alt="VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED Logo"
                width={263}
                height={199}
                className="h-12 w-auto object-contain"
                priority
              />
            </div>
            <h1 className="text-xl font-bold text-slate-900 mb-1">
              {institution.name}
            </h1>
            <p className="text-[10px] text-slate-600 mb-1">
              {institution.tagline}
            </p>
            <p className="text-[9px] text-slate-500">
              {institution.address} | {institution.city}, {institution.country} | Tel: {institution.phone} | Email: {institution.email}
            </p>
          </div>

          {/* Letter Title */}
          <div className="text-center mb-3">
            <h2 className="text-lg font-bold text-slate-900 underline">
              ADMISSION LETTER
            </h2>
            <p className="text-[10px] text-slate-600 mt-1">
              Date: {formatDate(letterDate)}
            </p>
          </div>

          {/* Recipient Info */}
          <div className="mb-3 text-[10px] text-slate-700">
            <p className="font-semibold">To:</p>
            <p className="font-semibold">{student.first_name} {student.last_name}</p>
            <p>Admission Number: {admissionNumber}</p>
            <p className="mt-1 font-semibold">RE: ADMISSION TO {program?.name?.toUpperCase() || 'YOUR PROGRAMME'}</p>
          </div>

          {/* Salutation */}
          <div className="mb-2">
            <p className="text-[10px] text-slate-700">
              Dear <span className="font-semibold">{student.first_name} {student.last_name}</span>,
            </p>
          </div>

          {/* Body */}
          <div className="text-[10px] text-slate-700 leading-relaxed mb-2">
            <p className="text-justify mb-2">
              We are pleased to inform you that you have been admitted to 
              <span className="font-semibold"> VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED</span> to pursue 
              <span className="font-semibold"> {program?.name || 'your chosen programme'}</span>{program?.code ? <span className="font-semibold">, {program.code}</span> : ''}.
            </p>

            <p className="text-justify mb-2">
              Your admission details are as follows:
            </p>

            {/* Student Details Table */}
            <div className="my-2 border border-slate-300">
              <table className="w-full text-[10px]">
                <tbody>
                  <tr className="border-b border-slate-200">
                    <td className="py-1 px-2 font-semibold bg-slate-50 w-1/3">Student Name</td>
                    <td className="py-1 px-2">{student.first_name} {student.last_name}</td>
                  </tr>
                  <tr className="border-b border-slate-200">
                    <td className="py-1 px-2 font-semibold bg-slate-50">Admission Number</td>
                    <td className="py-1 px-2">{admissionNumber}</td>
                  </tr>
                  <tr className="border-b border-slate-200">
                    <td className="py-1 px-2 font-semibold bg-slate-50">Programme</td>
                    <td className="py-1 px-2">{program?.name || '—'}</td>
                  </tr>
                  <tr className="border-b border-slate-200">
                    <td className="py-1 px-2 font-semibold bg-slate-50">Programme Code</td>
                    <td className="py-1 px-2">{program?.code || '—'}</td>
                  </tr>
                  <tr className="border-b border-slate-200">
                    <td className="py-1 px-2 font-semibold bg-slate-50">Mode of Study</td>
                    <td className="py-1 px-2">{modeOfStudy}</td>
                  </tr>
                  <tr className="border-b border-slate-200">
                    <td className="py-1 px-2 font-semibold bg-slate-50">Intake</td>
                    <td className="py-1 px-2">{intake?.name || '—'}</td>
                  </tr>
                  <tr className="border-b border-slate-200">
                    <td className="py-1 px-2 font-semibold bg-slate-50">Academic Year</td>
                    <td className="py-1 px-2">{academicYear}</td>
                  </tr>
                  <tr className="border-b border-slate-200">
                    <td className="py-1 px-2 font-semibold bg-slate-50">Programme Duration</td>
                    <td className="py-1 px-2">{program?.duration_months ? `${program.duration_months} months` : 'As per programme structure'}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Units and fees */}
            <div className="my-3">
              <p className="font-semibold text-[10px] mb-1">Units and fees</p>
              <div className="border border-slate-300">
                <table className="w-full text-[10px]">
                  <thead>
                    <tr className="bg-slate-100 text-left">
                      <th className="py-1 px-2 font-semibold w-16">Code</th>
                      <th className="py-1 px-2 font-semibold">Unit</th>
                      <th className="py-1 px-2 font-semibold text-right">Fee</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unitRows.length === 0 && (
                      <tr>
                        <td className="py-1 px-2 text-slate-500" colSpan={3}>
                          No units registered yet — the admissions office will confirm your units.
                        </td>
                      </tr>
                    )}
                    {unitRows.map((unit) => (
                      <tr key={unit.id} className="border-t border-slate-200">
                        <td className="py-1 px-2 font-mono">{unit.code || '—'}</td>
                        <td className="py-1 px-2">{unit.name}</td>
                        <td className="py-1 px-2 text-right">{formatCurrency(unit.unitFee)}</td>
                      </tr>
                    ))}
                    {tuitionFee > 0 && (
                      <tr className="border-t border-slate-200">
                        <td className="py-1 px-2" colSpan={2}>Programme tuition</td>
                        <td className="py-1 px-2 text-right">{formatCurrency(tuitionFee)}</td>
                      </tr>
                    )}
                    <tr className="border-t-2 border-slate-300 font-semibold">
                      <td className="py-1 px-2" colSpan={2}>Total tuition fees</td>
                      <td className="py-1 px-2 text-right">{formatCurrency(totalFees)}</td>
                    </tr>
                    <tr className="border-t border-slate-200">
                      <td className="py-1 px-2 text-slate-600" colSpan={2}>
                        Admission / application fee (paid, non-refundable)
                      </td>
                      <td className="py-1 px-2 text-right text-slate-600">
                        {formatCurrency(admissionFeeAmount)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="mt-1 text-[9px] text-slate-500">
                Unit fees are payable per semester. The admission/application fee is separate from
                tuition and has already been paid.
              </p>
            </div>
          </div>

          {/* Online Learning Statement */}
          <div className="mb-2 p-2 bg-slate-50 border border-slate-200 rounded">
            <p className="font-semibold mb-1 text-[10px]">Online Learning Information:</p>
            <p className="mb-1 text-[10px] text-justify leading-relaxed">
              As an online student, you will access learning resources, course materials, assignments, assessments, and academic communication through the <span className="font-semibold">VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED Student Portal and LMS</span>.
            </p>
            <p className="mb-1 text-[10px] text-justify leading-relaxed">
              Please <span className="font-semibold">create and complete your student account</span> using the registration details provided by <span className="font-semibold">VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED</span>. You are also required to create an account on the <span className="font-semibold">VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED LMS</span> at <a href="https://lms.excellenceonlinecollege.com/" target="_blank" rel="noopener noreferrer" className="text-blue-600 underline">https://lms.excellenceonlinecollege.com/</a>.
            </p>
            <p className="text-[10px] text-justify leading-relaxed">
              All important academic updates, course registration, examinations, and learning activities will be communicated through the official online platforms. You are encouraged to familiarize yourself with the Student Portal and LMS and actively participate in all online learning activities.
            </p>
          </div>

          {/* Closing */}
          <div className="mb-2">
            <p className="font-semibold text-[10px] text-justify leading-relaxed">
              We welcome you to VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED and look forward to supporting you throughout your academic journey. We wish you success in your studies.
            </p>
          </div>

          {/* Signature Section */}
          <div className="mb-3">
            <p className="text-[10px] text-slate-700 mb-2">
              Yours faithfully,
            </p>
            
            <div className="flex items-start gap-6">
              <div className="flex-1">
                <div className="border-t border-slate-900 pt-1">
                  <p className="text-[10px] font-semibold text-slate-900">Admissions Officer / Registrar</p>
                  <p className="text-[9px] text-slate-600">VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED</p>
                </div>
              </div>
              <div className="flex-shrink-0">
                <AdmissionStamp date={letterDate} />
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="mt-4 pt-2 border-t border-slate-300 text-center">
            <p className="text-[9px] text-slate-500">
              This is an official admission letter. For verification, contact the Admissions Office.
            </p>
            <p className="text-[9px] text-slate-500 mt-1">
              VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED | A Premier Institution of Higher Learning
            </p>
          </div>
        </div>
      </div>

      {/* Print styles */}
      <style jsx global>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 0;
          }
          
          body {
            margin: 0;
            padding: 0;
            background: white !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          
          .no-print {
            display: none !important;
          }
          
          #admission-letter {
            display: block !important;
            position: relative;
            left: auto;
            top: auto;
            width: 210mm;
            margin: 0;
            padding: 15mm;
            border: none !important;
            box-shadow: none !important;
            background: white !important;
            overflow: visible;
          }
          
          /* Ensure paragraphs don't overlap */
          #admission-letter p {
            display: block !important;
            margin-bottom: 0.5rem;
            line-height: 1.5;
            page-break-inside: avoid;
          }
          
          /* Ensure online learning section has proper spacing */
          #admission-letter .bg-slate-50 {
            page-break-inside: avoid;
          }
          
          /* Ensure stamp renders correctly */
          #admission-letter img {
            max-width: 100%;
            height: auto;
          }
        }
      `}</style>
    </div>
  );
}
