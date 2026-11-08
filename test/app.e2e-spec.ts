import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module.js';
import { FirebaseService } from './../src/firebase/firebase.service.js';
import { MailService } from './../src/mail/mail.service.js';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(FirebaseService)
      .useValue({
        verifyIdToken: async () => {
          throw new Error('Firebase is not used in this test');
        },
        passwordResetLink: async () => null,
        deleteUser: async () => undefined,
      })
      .overrideProvider(MailService)
      .useValue({
        sendOtp: async () => undefined,
        sendPasswordReset: async () => undefined,
      })
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  afterEach(async () => {
    await app.close();
  });
});
