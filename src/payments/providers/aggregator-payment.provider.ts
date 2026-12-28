import { Injectable, Logger } from '@nestjs/common';
import { PaymentIntent, PaymentProvider, PaymentResult } from '../interfaces/payment-provider.interface';

@Injectable()
export class AggregatorPaymentProvider implements PaymentProvider {
  name = 'AGGREGATOR';
  private readonly logger = new Logger(AggregatorPaymentProvider.name);

  async initiatePayment(intent: PaymentIntent): Promise<PaymentResult> {
    this.logger.warn('Aggregator provider called but API keys are not configured yet. Falling back to mock behavior.');
    // TODO: Implement Pesapal/Flutterwave API call here when keys arrive
    return {
      success: true,
      transactionId: `agg_pending_${Date.now()}`,
      reference: intent.orderId,
      message: 'Aggregator integration pending merchant approval.',
    };
  }

  async verifyPayment(transactionId: string): Promise<PaymentResult> {
    return {
      success: true,
      transactionId,
      message: 'Aggregator verification pending.',
    };
  }
}