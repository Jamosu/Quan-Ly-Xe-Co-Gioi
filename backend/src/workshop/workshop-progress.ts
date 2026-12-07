import { BadRequestException } from '@nestjs/common';
import { WorkshopDocumentStatus, WorkshopDocumentType, WorkshopRequestStatus as S, WorkshopRequestType } from '@prisma/client';

export const workshopNext: Record<S, S[]> = {
  RECEIVED: [S.ASSESSED], ASSESSED: [S.PLANNED], PLANNED: [S.IN_PROGRESS],
  IN_PROGRESS: [S.READY_FOR_ACCEPTANCE, S.WAITING_PARTS, S.WAITING_VENDOR],
  WAITING_PARTS: [S.IN_PROGRESS], WAITING_VENDOR: [S.IN_PROGRESS],
  READY_FOR_ACCEPTANCE: [S.HANDED_OVER, S.REWORK_REQUIRED], REWORK_REQUIRED: [S.IN_PROGRESS],
  HANDED_OVER: [S.COMPLETED], COMPLETED: [], CANCELLED: [],
};

export function validateProcessedAt(value: Date | undefined, createdAt: Date, lastProcessedAt?: Date | null) {
  if (!value || !Number.isFinite(value.getTime()) || value < createdAt || (lastProcessedAt && value < lastProcessedAt) || value > new Date()) {
    throw new BadRequestException('Nhập ngày giờ xử lý từ ngày lập phiếu, không trước lần xử lý gần nhất hoặc sau hiện tại.');
  }
}

export function validateWorkshopProgress(request: {
  type: WorkshopRequestType; status: S; documents: Array<{ type: WorkshopDocumentType; status: WorkshopDocumentStatus }>;
}, next: S, values: { rootCause?: string | null; resolution?: string | null; plannedStartAt?: Date | null; plannedEndAt?: Date | null; cancellationReason?: string | null; inspectionDate?: Date | null; inspectionExpiryDate?: Date | null }, note?: string) {
  if (request.status === S.CANCELLED && next === S.RECEIVED) {
    if (!note?.trim()) throw new BadRequestException('Nhập nội dung tiếp nhận lại phiếu chưa hoàn thành.');
    return;
  }
  if (!workshopNext[request.status].length) throw new BadRequestException('Phiếu đã đóng; không được sửa tiến độ hoặc biểu mẫu.');
  if (next !== request.status && next !== S.CANCELLED && !workshopNext[request.status].includes(next)) {
    throw new BadRequestException('Chỉ được ghi nhận bước tiếp theo; không được bỏ qua đánh giá, thực hiện, nghiệm thu và bàn giao.');
  }
  if (!note?.trim()) throw new BadRequestException('Nhập nội dung xử lý / kết quả của lần ghi nhận này.');
  if (next === S.CANCELLED) {
    if (!values.cancellationReason?.trim()) throw new BadRequestException('Nhập lý do hủy xử lý và đưa phiếu về tiếp nhận.');
    return;
  }
  if (next === request.status) return;
  if (request.type === WorkshopRequestType.INSPECTION && [S.WAITING_PARTS, S.WAITING_VENDOR].includes(next as any)) throw new BadRequestException('Kiểm định không dùng nhánh chờ vật tư / sửa ngoài.');
  const requireDocument = (type: WorkshopDocumentType) => {
    if (!request.documents.some(doc => doc.type === type && doc.status === WorkshopDocumentStatus.COMPLETED)) {
      throw new BadRequestException(`Cần nhập và hoàn tất biểu mẫu ${type.split('_')[0]} trước khi chuyển bước.`);
    }
  };
  if (next === S.ASSESSED) {
    if (!values.rootCause?.trim()) throw new BadRequestException('Nhập kết quả đánh giá / nguyên nhân.');
    requireDocument(WorkshopDocumentType.BM09_REQUEST);
    if (request.type === WorkshopRequestType.REPAIR) requireDocument(WorkshopDocumentType.BM01_INCIDENT);
  }
  if (next === S.PLANNED) {
    if (!values.resolution?.trim() || !values.plannedStartAt || !values.plannedEndAt || values.plannedEndAt <= values.plannedStartAt) {
      throw new BadRequestException('Nhập phương án và thời gian bắt đầu, kết thúc dự kiến hợp lệ.');
    }
    if (request.type === WorkshopRequestType.REPAIR) requireDocument(WorkshopDocumentType.BM02_REPAIR);
  }
  if (next === S.READY_FOR_ACCEPTANCE) {
    if (!values.resolution?.trim()) throw new BadRequestException('Nhập kết quả thực hiện.');
    requireDocument(WorkshopDocumentType.BM11_TECHNICAL_REPORT);
    if (request.type === WorkshopRequestType.INSPECTION && (!values.inspectionDate || !values.inspectionExpiryDate || values.inspectionExpiryDate <= values.inspectionDate)) {
      throw new BadRequestException('Nhập ngày kiểm định và hạn kiểm định mới sau ngày kiểm định.');
    }
  }
  if (next === S.HANDED_OVER) requireDocument(WorkshopDocumentType.BM12_ACCEPTANCE);
  if (next === S.COMPLETED && request.type !== WorkshopRequestType.INSPECTION) requireDocument(WorkshopDocumentType.BM10_REPAIR_HISTORY);
}
