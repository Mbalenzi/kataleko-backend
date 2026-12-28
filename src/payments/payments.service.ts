import { Injectable } from '@nestjs/common';
import { PaymentProvider, PaymentIntent, PaymentResult } from './interfaces/payment-provider.interface';
import { MockPaymentProvider } from './providers/mock-payment.provider';
import { AggregatorPaymentProvider } from './providers/aggregator-payment.provider';

@Injectable()
export class PaymentsService {
  private providers: Map<string, PaymentProvider> = new Map();

  constructor(
    private readonly mockProvider: MockPaymentProvider,
    private readonly aggregatorProvider: AggregatorPaymentProvider,
  ) {
    // Map payment methods to their providers
    this.providers.set('MOCK', this.mockProvider);
    this.providers.set('MTN_MOMO', this.aggregatorProvider);
    this.providers.set('AIRTEL_MONEY', this.aggregatorProvider);
    
    // Default fallback for safety
    this.providers.set('DEFAULT', this.mockProvider);
  }

  getProvider(method: string): PaymentProvider {
    return this.providers.get(method.toUpperCase()) || this.providers.get('DEFAULT')!;
  }

  async initiate(intent: PaymentIntent, method: string): Promise<PaymentResult> {
    const provider = this.getProvider(method);
    return provider.initiatePayment(intent);
  }

  async verify(transactionId: string, method: string): Promise<PaymentResult> {
    const provider = this.getProvider(method);
    return provider.verifyPayment(transactionId);
  }
}