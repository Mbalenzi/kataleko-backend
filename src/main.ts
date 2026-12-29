import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { AppModule } from './app.module';

const ALLOWED_ORIGINS = [
  'https://kataleko-frontend.vercel.app',
  'http://localhost:5173',
  'http://localhost:4173',
];

function clientKey(req: any): string {
  const cf = req.headers['cf-connecting-ip'];
  const xff = req.headers['x-forwarded-for'];
  const raw =
    typeof cf === 'string' && cf.trim()
      ? cf.trim()
      : typeof xff === 'string' && xff.trim()
        ? xff.split(',')[0].trim()
        : (req.ip ?? '0.0.0.0');
  return ipKeyGenerator(raw);
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const expressApp = app.getHttpAdapter().getInstance();
  expressApp.set('trust proxy', 1);

  app.use(helmet());

  app.use(
    rateLimit({
      windowMs: 60_000,
      limit: 300,
      standardHeaders: true,
      legacyHeaders: false,
      keyGenerator: clientKey,
    }),
  );

  const authLimiter = rateLimit({
    windowMs: 60_000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: clientKey,
    message: { message: 'Too many attempts. Wait one minute and try again.' },
  });
  app.use('/auth/login', authLimiter);
  app.use('/auth/register', authLimiter);

  app.enableCors({
    origin: ALLOWED_ORIGINS,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );

  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  console.log(`Kataleko Backend running on port ${port}`);
}
bootstrap();