CREATE TABLE "DailyMetric" (
 "id" TEXT NOT NULL,
 "userId" TEXT NOT NULL,
 "date" DATE NOT NULL,
 "type" TEXT NOT NULL,
 "value" DOUBLE PRECISION NOT NULL,
 "unit" TEXT NOT NULL,
 "source" TEXT NOT NULL,
 "manualOverride" BOOLEAN NOT NULL DEFAULT false,
 "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "DailyMetric_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "DailyMetric_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "DailyMetric_userId_date_type_key" ON "DailyMetric"("userId", "date", "type");
CREATE TABLE "UserPreference" (
 "userId" TEXT NOT NULL,
 "weightUnit" TEXT NOT NULL DEFAULT 'kg',
 "heightUnit" TEXT NOT NULL DEFAULT 'cm',
 "distanceUnit" TEXT NOT NULL DEFAULT 'km',
 "timeFormat" TEXT NOT NULL DEFAULT '24',
 "timeZone" TEXT NOT NULL DEFAULT 'Asia/Hong_Kong',
 CONSTRAINT "UserPreference_pkey" PRIMARY KEY ("userId"),
 CONSTRAINT "UserPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
