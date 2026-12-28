import { Module } from '@nestjs/common';
import { PaymentsService } from './payments.service';
import { MockPaymentProvider } from './providers/mock-payment.provider';
import { AggregatorPaymentProvider } from './providers/aggregator-payment.provider';

@Module({
  providers: [PaymentsService, MockPaymentProvider, AggregatorPaymentProvider],
  exports: [PaymentsService], // Export so OrdersModule can use it
})
export class PaymentsModule {}