import { Injectable } from '@nestjs/common';
import {
  PaymentProvider,
  PaymentIntent,
  PaymentResult,
} from './interfaces/payment-provider.interface';
import { MockPaymentProvider } from './providers/mock-payment.provider';
import { AggregatorPaymentProvider } from './providers/aggregator-payment.provider';
import { DarajaPaymentProvider } from './providers/daraja-payment.provider';

@Injectable()
export class PaymentsService {
  private providers: Map<string, PaymentProvider> = new Map();

  constructor(
    private readonly mockProvider: MockPaymentProvider,
    private readonly aggregatorProvider: AggregatorPaymentProvider,
    private readonly darajaProvider: DarajaPaymentProvider,
  ) {
    this.providers.set('MOCK', this.mockProvider);
    this.providers.set('MTN_MOMO', this.aggregatorProvider);
    this.providers.set('AIRTEL_MONEY', this.aggregatorProvider);
    this.providers.set('MPESA_DARAJA', this.darajaProvider);
    this.providers.set('DEFAULT', this.mockProvider);
  }

  getProvider(method: string): PaymentProvider {
    return (
      this.providers.get(method.toUpperCase()) || this.providers.get('DEFAULT')!
    );
  }

  async initiate(intent: PaymentIntent, method: string): Promise<PaymentResult> {
    return this.getProvider(method).initiatePayment(intent);
  }

  async verify(transactionId: string, method: string): Promise<PaymentResult> {
    return this.getProvider(method).verifyPayment(transactionId);
  }
}