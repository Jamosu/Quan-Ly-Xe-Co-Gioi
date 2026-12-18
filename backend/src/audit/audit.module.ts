import { Module } from '@nestjs/common';
import { AuditController, AuditEventsController } from './audit.controller';
import { AuditService } from './audit.service';
import { AuditRecoveryService } from './audit-recovery.service';

@Module({ controllers: [AuditController, AuditEventsController], providers: [AuditService, AuditRecoveryService] })
export class AuditModule {}
