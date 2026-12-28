export interface PaymentIntent {
  orderId: string;
  amount: number; // in UGX
  currency: string; // 'UGX'
  description: string;
  payerPhone?: string; // for Mobile Money push prompts
  callbackUrl?: string; // for webhooks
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