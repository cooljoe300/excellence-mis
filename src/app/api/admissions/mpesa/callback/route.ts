import { NextResponse } from 'next/server';
import { normalizeKenyanPhone, parseStkCallback } from '@/lib/mpesa';
import { createAdminClient } from '@/lib/supabase/admin';
import { ADMISSION_FEE, finalizeAdmission } from '@/lib/admissions';

// Safaricom (and Co-op relays) retry callbacks; every branch must be
// idempotent and always answer 200 so the transaction is not retried forever.
export async function POST(request: Request) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ResultCode: 1, ResultDesc: 'Invalid callback payload' });
  }

  const callback = parseStkCallback(body);
  if (!callback) {
    return NextResponse.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  }

  const succeeded = callback.resultCode === 0 && Boolean(callback.mpesaReceiptNumber);

  try {
    const admin = createAdminClient();

    let payment: {
      id: string;
      status: string;
      application_id: string;
      phone_number: string;
    } | null = null;
    if (callback.checkoutRequestId) {
      const { data } = await admin
        .from('admission_application_payments')
        .select('*')
        .eq('checkout_request_id', callback.checkoutRequestId)
        .maybeSingle();
      payment = data;
    }
    if (!payment && callback.merchantRequestId) {
      const { data } = await admin
        .from('admission_application_payments')
        .select('*')
        .eq('merchant_request_id', callback.merchantRequestId)
        .maybeSingle();
      payment = data;
    }

    if (!payment) {
      console.warn(
        'Admissions M-Pesa callback for unknown request:',
        callback.checkoutRequestId || callback.merchantRequestId
      );
      return NextResponse.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    }

    if (payment.status === 'completed') {
      return NextResponse.json({ ResultCode: 0, ResultDesc: 'Already processed' });
    }

    // Only mark paid when the provider confirms success, the amount covers the
    // admission fee, and the paying phone matches the number that requested
    // the prompt. Partial or mismatched callbacks stay unverified.
    const amountCoversFee = callback.amount >= ADMISSION_FEE;
    const callbackPhone = callback.phoneNumber
      ? normalizeKenyanPhone(callback.phoneNumber)
      : null;
    const storedPhone = normalizeKenyanPhone(payment.phone_number);
    const phoneMatches = !callbackPhone || !storedPhone || callbackPhone === storedPhone;
    const confirmed = succeeded && amountCoversFee && phoneMatches;

    const { error: updateError } = await admin
      .from('admission_application_payments')
      .update({
        status: confirmed ? 'completed' : 'failed',
        result_code: callback.resultCode,
        result_desc: callback.resultDesc || 'Unknown result',
        mpesa_receipt_number: confirmed ? callback.mpesaReceiptNumber : null,
        raw_callback: body,
        updated_at: new Date().toISOString(),
      })
      .eq('id', payment.id)
      .in('status', ['pending', 'failed']);

    if (updateError) {
      console.error('Admissions M-Pesa callback update failed:', updateError.message);
      return NextResponse.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    }

    if (confirmed) {
      const finalized = await finalizeAdmission(payment.application_id);
      if (finalized.error) {
        console.error('Admissions finalisation failed:', finalized.error);
      }
    }
  } catch (error) {
    console.error('Admissions M-Pesa callback handler failed:', error);
  }

  return NextResponse.json({ ResultCode: 0, ResultDesc: 'Accepted' });
}
