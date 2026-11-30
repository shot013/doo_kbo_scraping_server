import './instrument'; // sentry settings

import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

const port: number = 3651;

const DEFAULT_ADMIN_WEB_ORIGINS =
  'https://shot013.github.io,http://localhost:5173';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);

  // 관리자 웹(GitHub Pages)만 브라우저 교차 출처 호출을 허용한다. 앱은 CORS와 무관하다.
  const origins = config
    .get<string>('ADMIN_WEB_ORIGINS', DEFAULT_ADMIN_WEB_ORIGINS)
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
  app.enableCors({
    origin: origins,
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type'],
    maxAge: 600,
  });

  // 종료 시 메모리에 모인 요청 지표를 DB에 쓰고 내려간다.
  app.enableShutdownHooks();
  await app.listen(port);
}

bootstrap().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
