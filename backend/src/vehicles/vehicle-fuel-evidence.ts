import { documentUrl } from '../common/utils/document-url';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { OperationalActor } from '../common/utils/operational-access';
export interface FuelEvidence { key?: string; url?: string; sha256?: string; name: string; reason: string; expectedUpdatedAt: string }
export function assertFuelEvidence(actor: OperationalActor, proof?: FuelEvidence, subject: 'định mức nhiên liệu' | 'đồng hồ' = 'định mức nhiên liệu') {
 const meterOperator = subject === 'đồng hồ' && ['A01', 'A02', 'A06'].includes(actor.permissionGroup?.code || '');
 if (actor.role !== 'SUPER_ADMIN' && actor.permissionGroup?.code !== 'A03' && !meterOperator) throw new ForbiddenException(`Chỉ A03 – Chuyên viên Ban Cơ giới được sửa ${subject}.`);
 if ((!proof?.key && !proof?.url) || !proof?.name || typeof proof.reason !== 'string' || !proof.reason.trim() || proof.reason.length > 2000) throw new BadRequestException(`Thay đổi ${subject} cần liên kết HTTPS của minh chứng và lý do kiểm tra.`);
 if (proof.url) documentUrl(proof.url);
 if (typeof proof.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(proof.expectedUpdatedAt))) throw new BadRequestException('Thiếu phiên bản xe, vui lòng tải lại.');
}
