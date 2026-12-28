import { Injectable } from '@nestjs/common';
import { PaymentIntent, PaymentProvider, PaymentResult } from '../interfaces/payment-provider.interface';

@Injectable()
export class MockPaymentProvider implements PaymentProvider {
  name = 'MOCK';

  async initiatePayment(intent: PaymentIntent): Promise<PaymentResult> {
    // Simulates a successful payment prompt for testing
    return {
      success: true,
      transactionId: `mock_tx_${Date.now()}`,
      reference: intent.orderId,
      message: 'Mock payment initiated. Awaiting confirmation.',
    };
  }

  async verifyPayment(transactionId: string): Promise<PaymentResult> {
    return {
      success: true,
      transactionId,
      message: 'Mock payment verified successfully.',
    };
  }
}