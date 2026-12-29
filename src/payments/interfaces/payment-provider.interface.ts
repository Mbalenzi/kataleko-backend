export interface PaymentIntent {
  orderId: string;
  amount: number;
  currency: string;
  description: string;
  payerPhone?: string;
  callbackUrl?: string;
  email?: string;
  network?: string;
}

export interface PaymentResult {
  success: boolean;
  transactionId?: string;
  reference?: string;
  message?: string;
  rawResponse?: any;
}

export interface PaymentProvider {
  name: string;
  initiatePayment(intent: PaymentIntent): Promise<PaymentResult>;
  verifyPayment(transactionId: string): Promise<PaymentResult>;
}