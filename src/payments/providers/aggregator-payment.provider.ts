import { Injectable, Logger } from '@nestjs/common';
import { PaymentIntent, PaymentProvider, PaymentResult } from '../interfaces/payment-provider.interface';

const FLW_BASE = 'https://api.flutterwave.com/v3';

@Injectable()
export class AggregatorPaymentProvider implements PaymentProvider {
  name = 'AGGREGATOR';
  private readonly logger = new Logger(AggregatorPaymentProvider.name);

  private get secret(): string | undefined {
    return process.env.FLW_SECRET_KEY;
  }

  async initiatePayment(intent: PaymentIntent): Promise<PaymentResult> {
    if (!this.secret) {
      this.logger.warn('FLW_SECRET_KEY not set — simulator mode until merchant approval lands.');
      return {
        success: true,
        transactionId: `agg_pending_${Date.now()}`,
        reference: intent.orderId,
        message: 'Payment prompt initiated. Buyer must confirm to complete payment.',
      };
    }

    const txRef = `kat-${intent.orderId}-${Date.now()}`;
    const network = intent.network === 'AIRTEL_MONEY' ? 'AIRTEL' : 'MTN';
    const phone = (intent.payerPhone ?? '').replace(/\D/g, '');

    const res = await fetch(`${FLW_BASE}/charges?type=mobile_money_uganda`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.secret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        tx_ref: txRef,
        amount: intent.amount,
        currency: intent.currency || 'UGX',
        email: intent.email || `${phone || 'buyer'}@kataleko.ug`,
        phone_number: intent.payerPhone,
        network,
        redirect_url: `${process.env.APP_URL ?? 'https://kataleko-frontend.vercel.app'}/orders`,
        meta: { orderId: intent.orderId, platform: 'kataleko' },
      }),
    });
    const data = await res.json().catch(() => null);

    if (!res.ok || data?.status !== 'success') {
      return {
        success: false,
        reference: txRef,
        message: data?.message ?? `Provider charge failed (${res.status})`,
        rawResponse: data,
      };
    }

    const needsRedirect = data?.meta?.authorization?.mode === 'redirect';
    return {
      success: true,
      transactionId: txRef,
      reference: txRef,
      message: needsRedirect
        ? 'Open the payment link to approve the mobile-money charge.'
        : 'Payment prompt sent to the buyer phone. Approve with PIN.',
      rawResponse: data,
    };
  }

  async verifyPayment(transactionId: string): Promise<PaymentResult> {
    if (!this.secret) {
      return { success: true, transactionId, message: 'Simulator verification passed.' };
    }
    const res = await fetch(
      `${FLW_BASE}/transactions/verify_by_reference?tx_ref=${encodeURIComponent(transactionId)}`,
      { headers: { Authorization: `Bearer ${this.secret}` } },
    );
    const data = await res.json().catch(() => null);
    const ok = res.ok && data?.status === 'success' && data?.data?.status === 'successful';
    return {
      success: ok,
      transactionId,
      message: ok ? 'Provider confirmed payment.' : data?.message ?? 'Provider has not confirmed this payment yet.',
      rawResponse: data,
    };
  }
}