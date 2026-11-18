import { NextResponse } from 'next/server';
import { extractStkCallbackMetadata, normalizeKenyanPhone } from '@/lib/mpesa';
import { createAdminClient } from '@/lib/supabase/admin';
import { ADMISSION_FEE, finalizeAdmission } from '@/lib/admissions';

interface StkCallbackBody {
  Body?: {
    stkCallback?: {
      MerchantRequestID?: string;
      CheckoutRequestID?: string;
      ResultCode?: number;
      ResultDesc?: string;
      CallbackMetadata?: {
        Item?: { Name?: string; Value?: string | number }[];
      };
    };
  };
}

// Safaricom retries callbacks; every branch must be idempotent and always
// answer 200 so the transaction is not retried forever.
export async function POST(request: Request) {
  let body: StkCallbackBody;

  try {
    body = (await request.json()) as StkCallbackBody;
  } catch {
    return NextResponse.json({ ResultCode: 1, ResultDesc: 'Invalid callback payload' });
  }

  const callback = body.Body?.stkCallback;
  if (!callback?.CheckoutRequestID) {
    return NextResponse.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  }

  const metadata = extractStkCallbackMetadata(callback.CallbackMetadata?.Item);
  const succeeded = callback.ResultCode === 0 && Boolean(metadata.mpesaReceiptNumber);

  try {
    const admin = createAdminClient();

    const { data: payment } = await admin
      .from('admission_application_payments')
      .select('*')
      .eq('checkout_request_id', callback.CheckoutRequestID)
      .maybeSingle();

    if (!payment) {
      console.warn('Admissions M-Pesa callback for unknown checkout:', callback.CheckoutRequestID);
      return NextResponse.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    }

    if (payment.status === 'completed') {
      return NextResponse.json({ ResultCode: 0, ResultDesc: 'Already processed' });
    }

    // Only mark paid when Safaricom confirms success, the amount covers the
    // admission fee, and the paying phone matches the number that requested
    // the prompt. Partial or mismatched callbacks stay unverified.
    const amountCoversFee = Number(metadata.amount) >= ADMISSION_FEE;
    const callbackPhone = metadata.phoneNumber
      ? normalizeKenyanPhone(metadata.phoneNumber)
      : null;
    const storedPhone = normalizeKenyanPhone(payment.phone_number);
    const phoneMatches = !callbackPhone || !storedPhone || callbackPhone === storedPhone;
    const confirmed = succeeded && amountCoversFee && phoneMatches;

    const { error: updateError } = await admin
      .from('admission_application_payments')
      .update({
        status: confirmed ? 'completed' : 'failed',
        result_code: callback.ResultCode ?? 1,
        result_desc: callback.ResultDesc ?? 'Unknown result',
        mpesa_receipt_number: confirmed ? metadata.mpesaReceiptNumber : null,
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
