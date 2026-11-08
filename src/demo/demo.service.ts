import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { FirebaseService } from '../firebase/firebase.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { demoConfig } from './demo-config.js';
import { seedDemo } from './demo-data.js';

/** With DEMO_MODE=true, refreshes the demo account's data every time the API starts. */
@Injectable()
export class DemoService implements OnApplicationBootstrap {
  private readonly logger = new Logger(DemoService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(FirebaseService) private readonly firebase: FirebaseService,
  ) {}

  async onApplicationBootstrap() {
    const config = demoConfig();
    if (!config.enabled) return;
    try {
      const uid = await this.firebase.uidForEmail(config.email);
      if (!uid) {
        this.logger.warn(`DEMO_MODE: no Firebase account for ${config.email}. Sign it up in the app once.`);
        return;
      }
      const user = await this.prisma.user.upsert({
        where: { firebaseUid: uid },
        update: { email: config.email },
        create: { firebaseUid: uid, email: config.email },
      });
      const result = await seedDemo(this.prisma, user.id);
      this.logger.warn(
        `DEMO_MODE is on (this computer only). ${config.email} has ${result.days} days of example data; its 2FA code is filled in by the app.`,
      );
    } catch (reason) {
      // The API still starts; the demo data is a convenience.
      this.logger.error(`DEMO_MODE: could not prepare demo data: ${String(reason)}`);
    }
  }
}
