import { NextResponse } from 'next/server';
import { parseStkCallback } from '@/lib/mpesa';
import { createAdminClient } from '@/lib/supabase/admin';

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

  try {
    const supabase = createAdminClient();

    // Co-op callbacks may only carry the MessageReference we stored as the
    // merchant request id, so fall back to it when the checkout id is absent
    // or unknown.
    let matchedRequest: { checkout_request_id: string | null; amount: number | string | null } | null = null;
    if (callback.checkoutRequestId) {
      const { data: stkRequest } = await supabase
        .from('mpesa_stk_push_requests')
        .select('checkout_request_id, amount')
        .eq('checkout_request_id', callback.checkoutRequestId)
        .maybeSingle();
      matchedRequest = stkRequest;
    }
    if (!matchedRequest?.checkout_request_id && callback.merchantRequestId) {
      const { data: stkRequest } = await supabase
        .from('mpesa_stk_push_requests')
        .select('checkout_request_id, amount')
        .eq('merchant_request_id', callback.merchantRequestId)
        .maybeSingle();
      matchedRequest = stkRequest;
    }

    const checkoutRequestId = matchedRequest?.checkout_request_id ?? '';
    if (!checkoutRequestId) {
      console.warn('M-Pesa callback could not be matched:', callback.merchantRequestId);
      return NextResponse.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    }

    if (callback.resultCode === 0) {
      // A successful callback must carry a receipt and match the amount we
      // requested before any fee balance is credited.
      if (!callback.mpesaReceiptNumber) {
        console.warn('M-Pesa success callback without receipt ignored:', checkoutRequestId);
        return NextResponse.json({ ResultCode: 0, ResultDesc: 'Accepted' });
      }
      const requestAmount = Number(matchedRequest?.amount ?? 0);
      if (
        callback.amount > 0 &&
        Number.isFinite(requestAmount) &&
        Math.abs(callback.amount - requestAmount) > 0.01
      ) {
        console.warn('M-Pesa callback amount mismatch ignored:', {
          checkoutRequestId,
          callbackAmount: callback.amount,
          requestAmount,
        });
        return NextResponse.json({ ResultCode: 0, ResultDesc: 'Accepted' });
      }
    }

    const { data, error } = await supabase.rpc('complete_mpesa_stk_payment', {
      p_checkout_request_id: checkoutRequestId,
      p_result_code: callback.resultCode,
      p_result_desc: callback.resultDesc || 'Unknown result',
      p_mpesa_receipt: callback.mpesaReceiptNumber,
      p_raw_callback: body,
    });

    if (error) {
      console.error('M-Pesa callback error:', error.message);
    } else if (data && typeof data === 'object' && 'error' in data) {
      console.error('M-Pesa callback rejected:', data.error);
    }
  } catch (error) {
    console.error('M-Pesa callback handler failed:', error);
  }

  return NextResponse.json({ ResultCode: 0, ResultDesc: 'Accepted' });
}
