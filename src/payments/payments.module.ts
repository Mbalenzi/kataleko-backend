import { Module } from '@nestjs/common';
import { PaymentsService } from './payments.service';
import { DarajaService } from './daraja.service';
import { MockPaymentProvider } from './providers/mock-payment.provider';
import { AggregatorPaymentProvider } from './providers/aggregator-payment.provider';
import { DarajaPaymentProvider } from './providers/daraja-payment.provider';

@Module({
  providers: [
    PaymentsService,
    DarajaService,
    MockPaymentProvider,
    AggregatorPaymentProvider,
    DarajaPaymentProvider,
  ],
  exports: [PaymentsService, DarajaService],
})
export class PaymentsModule {}