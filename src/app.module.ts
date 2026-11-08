import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';

import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AuthModule } from './auth/auth.module.js';
import { FirebaseModule } from './firebase/firebase.module.js';
import { HealthController } from './health/health.controller.js';
import { WellnessController } from './health/wellness.controller.js';
import { WellnessService } from './health/wellness.service.js';
import { MailModule } from './mail/mail.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { UsersController } from './users/users.controller.js';
import { RecipesController } from './recipes/recipes.controller.js';
import { RecipesService } from './recipes/recipes.service.js';
import { GroupsController } from './groups/groups.controller.js';
import { GroupsService } from './groups/groups.service.js';
import { CareController } from './care/care.controller.js';
import { CareService } from './care/care.service.js';
import { DemoService } from './demo/demo.service.js';
import { MonitoringModule } from './monitoring/monitoring.module.js';
import { AiController } from './ai/ai.controller.js';
import { AiService } from './ai/ai.service.js';
import { DeepSeekClient } from './ai/deepseek.client.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    // General limit for every endpoint; sensitive ones set a tighter limit of their own.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    PrismaModule,
    FirebaseModule,
    MailModule,
    AuthModule,
    MonitoringModule,
  ],
  controllers: [
    AppController,
    UsersController,
    HealthController,
    WellnessController,
    RecipesController,
    GroupsController,
    CareController,
    AiController,
  ],
  providers: [
    AppService,
    WellnessService,
    RecipesService,
    GroupsService,
    CareService,
    DemoService,
    AiService,
    DeepSeekClient,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
