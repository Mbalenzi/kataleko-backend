import { Injectable } from '@nestjs/common';
import { DarajaService } from '../daraja.service';
import {
  PaymentIntent,
  PaymentProvider,
  PaymentResult,
} from '../interfaces/payment-provider.interface';

@Injectable()
export class DarajaPaymentProvider implements PaymentProvider {
  name = 'MPESA_DARAJA';

  constructor(private daraja: DarajaService) {}

  async initiatePayment(intent: PaymentIntent): Promise<PaymentResult> {
    const res: any = await this.daraja.stkPush(
      intent.amount,
      intent.payerPhone ?? '',
      intent.orderId,
    );
    return {
      success: true,
      transactionId: res?.CheckoutRequestID ?? intent.orderId,
      reference: intent.orderId,
      message:
        '📱 M-Pesa STK Push sent. Buyer must enter their PIN to complete payment.',
      rawResponse: res,
    };
  }

  async verifyPayment(transactionId: string): Promise<PaymentResult> {
    return {
      success: true,
      transactionId,
      message: 'M-Pesa payment confirmed (sandbox).',
    };
  }
}