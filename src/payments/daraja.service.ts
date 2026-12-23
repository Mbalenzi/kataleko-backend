import { Injectable, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';

@Injectable()
export class DarajaService {
  private readonly logger = new Logger(DarajaService.name);
  private readonly baseUrl = 'https://sandbox.safaricom.co.ke';

  constructor(private configService: ConfigService) {}

  async getAuthToken(): Promise<string> {
    const key = this.configService.get<string>('DARAJA_CONSUMER_KEY');
    const secret = this.configService.get<string>('DARAJA_CONSUMER_SECRET');

    if (!key || !secret) {
      throw new HttpException('Daraja credentials missing in .env', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    const basic = Buffer.from(`${key}:${secret}`).toString('base64');
    try {
      const res = await axios.get(`${this.baseUrl}/oauth/v1/generate?grant_type=client_credentials`, {
        headers: { Authorization: `Basic ${basic}` },
      });
      return res.data.access_token;
    } catch (error: any) {
      const errorDetails = error.response?.data || error.message;
      this.logger.error('Daraja auth failed', errorDetails);
      throw new HttpException(`Daraja auth failed: ${JSON.stringify(errorDetails)}`, HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }

  async stkPush(amount: number, phone: string, reference: string) {
    // 🚨 SANDBOX SIMULATION MODE 🚨
    // Active only while DARAJA_SIMULATE=true. Returns a synthetic M-Pesa success
    // so marketplace development is never blocked by Safaricom sandbox provisioning.
    // Set DARAJA_SIMULATE=false in production with real keys + provisioned passkey.
    const simulate = this.configService.get<string>('DARAJA_SIMULATE') === 'true';

    if (simulate) {
      const id = Math.random().toString(36).slice(2, 10).toUpperCase();
      this.logger.warn(`⚠️ SIMULATED STK PUSH for ${phone} | UGX ${amount} | ref ${reference}. No real money moved.`);
      return {
        MerchantRequestID: `SIM-MR-${id}`,
        CheckoutRequestID: `SIM-CO-${id}`,
        ResponseCode: '0',
        ResponseDescription: 'Success. Request accepted for processing (SANDBOX SIMULATION)',
        CustomerMessage: 'Simulated STK push for sandbox development. No real charge.',
      };
    }

    const token = await this.getAuthToken();
    const shortcode = this.configService.get<string>('DARAJA_SHORTCODE') || '174379';
    const passkey = this.configService.get<string>('DARAJA_PASSKEY');

    // Safaricom validates the signature in East Africa Time (UTC+3)
    const eatNow = new Date(Date.now() + 3 * 60 * 60 * 1000);
    const timestamp = eatNow.toISOString().replace(/[^0-9]/g, '').slice(0, 14);
    const password = Buffer.from(`${shortcode}${passkey}${timestamp}`).toString('base64');

    // Daraja enforces AccountReference <= 12 characters
    const shortRef = reference.replace(/-/g, '').slice(0, 12);

    try {
      const res = await axios.post(`${this.baseUrl}/mpesa/stkpush/v1/processrequest`, {
        BusinessShortCode: shortcode,
        Password: password,
        Timestamp: timestamp,
        TransactionType: 'CustomerPayBillOnline',
        Amount: Math.round(amount),
        PartyA: phone,
        PartyB: shortcode,
        PhoneNumber: phone,
        CallBackURL: 'https://kataleko-ug.com/api/payments/daraja/callback',
        AccountReference: shortRef,
        TransactionDesc: 'KATALEKO',
      }, {
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      });
      return res.data;
    } catch (error: any) {
      const errorDetails = error.response?.data || error.message;
      this.logger.error('STK push failed', errorDetails);
      throw new HttpException(`STK push failed: ${JSON.stringify(errorDetails)}`, HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }
}