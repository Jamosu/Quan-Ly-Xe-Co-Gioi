const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { fleetLocalDay, withPlanCode, withWorkCode, withDiaryCode } = require('../dist/common/utils/fleet-record-code');

module.exports = async ({ api, tx, cgl, item, plan, planToken, headToken, adminToken, headId, password, passwordHash }) => {
  const date = fleetLocalDay();
  const query = new URLSearchParams({ managementUnitId: String(cgl.id), startAt: date + 'T05:00:00+07:00', endAt: date + 'T07:00:00+07:00', availableOnly: '1' });
  const vehicle = await tx.vehicle.create({ data: { code: 'TEST-PLAN-' + randomUUID(), name: 'Máy ủi kiểm thử', category: 'MAY_UI',
    assetGroup: 'MAY_CONG_TRINH', status: 'HOAT_DONG', createdAt: new Date(date + 'T00:00:00+07:00'), managementUnitId: cgl.id, assignedUnitCode: cgl.code,
    complexCode: cgl.complexCode, unit: cgl.complexCode, fuelQuotaRate: 5 } });
  let refs = await api('GET', '/fleet-work/context?' + query, planToken);
  assert.ok(refs.drivers.length, 'CGLĐ needs an active driver in fleet_test');
  if (!refs.teamLeaders.length) {
    await tx.employeeRecord.update({ where: { id: refs.drivers[0].id }, data: { fullName: 'Tài xế kiểm thử phân công', isTeamLeader: true, team: cgl.code } });
    refs = await api('GET', '/fleet-work/context?' + query, planToken);
  }
  assert.ok(refs.teamLeaders.length, 'CGLĐ needs a driver eligible as team leader');
  const employeeId = refs.drivers[0].id;
  const driverTag = 'test-driver-' + randomUUID();
  const driver = await tx.user.upsert({
    where: { employeeRecordId_application: { employeeRecordId: employeeId, application: 'FLEET' } },
    update: { passwordHash, role: 'DRIVER', isActive: true, permissionGroupId: null },
    create: { username: driverTag, code: driverTag, fullName: refs.drivers[0].fullName, passwordHash, role: 'DRIVER', employeeRecordId: employeeId, unit: cgl.complexCode },
  });
  const driverAuth = await api('POST', '/auth/login', null, { username: driver.username, password });
  const batch = await tx.fleetWorkBatch.findFirstOrThrow({ where: { planId: plan.id } });
  const equipment = refs.assets.find(asset => asset.type === 'VEHICLE' && asset.id === vehicle.id);
  assert.ok(equipment, 'No compatible available asset for CGLĐ');
  const resource = equipment.type === 'VEHICLE' ? { vehicleId: equipment.id } : { implementId: equipment.id };
  const baseWork = { ...resource, clientRequestId: randomUUID(), managementUnitId: cgl.id,
    driverEmployeeId: refs.drivers[0].id, teamLeaderEmployeeId: refs.teamLeaders[0].id,
    title: item.title, workLocation: item.workLocation, jobId: item.jobId, outputUnit: item.outputUnit,
    plannedQuantity: 20, startAt: date + 'T05:00:00+07:00', endAt: date + 'T06:00:00+07:00' };
  const past = fleetLocalDay(new Date(Date.now() - 8 * 86400000));
  await api('POST', '/fleet-work', planToken, { ...baseWork, startAt: past + 'T05:00:00+07:00', endAt: past + 'T06:00:00+07:00' }, 400);
  const planUrl = '/fleet-work-plans/' + plan.id;
  const batchUrl = '/fleet-work/batches/' + batch.id;
  const work = await api('POST', '/fleet-work', planToken, { ...baseWork, batchId: batch.id }, 201);
  const workUrl = '/fleet-work/' + work.id;
  assert.equal((await api('GET', workUrl, planToken)).displayStatus, 'ASSIGNED');
  const pending = await api('GET', '/fleet-work/pending?' + new URLSearchParams({
    managementUnitId: cgl.id, startAt: batch.startDate.toISOString(), endAt: new Date(+batch.startDate + 86400000).toISOString(), search: batch.title, limit: 100,
  }), planToken);
  assert.ok(pending.items.every(row => row.id !== batch.id));
  const expected = withPlanCode(plan).displayCode;
  const workCode = withWorkCode(work).displayCode;
  assert.equal(work.displayCode, workCode);
  const rows = await api('GET', '/fleet-work/plan/' + plan.id, planToken);
  assert.equal(rows.items.find(row => row.id === work.id).displayCode, workCode);
  assert.equal((await api('GET', '/fleet-work/' + work.id, planToken)).displayCode, workCode);
  const meterStart = 100;
  const report = { meterType: 'HOURS', meterStart, meterEnd: meterStart + 1, actualOutput: 0, receivedFuel: 0, actualHours: 1, idleHours: 0, fuelRate: 5, submit: true };
  const [outside] = await api('POST', '/fleet-work/outside-plan', planToken, { items: [{ ...baseWork, clientRequestId: randomUUID(),
    startAt: date + 'T07:00:00+07:00', endAt: date + 'T08:00:00+07:00' }] }, 201);
  assert.ok(outside.id > work.id);
  assert.equal(outside.batchId, null);
  assert.equal((await api('GET', '/fleet-work/' + outside.id, planToken)).diaries.length, 0);
  const outsideDiary = await api('POST', '/daily-reports', driverAuth.accessToken, { ...report, ...resource,
    clientRequestId: randomUUID(), assignmentId: outside.id, assignmentVersion: outside.version, reportDate: date,
    managementUnitId: cgl.id, jobId: item.jobId, operatorName: 'Tài xế theo phân công',
    workLocation: item.workLocation, outputUnit: item.outputUnit, teamLeaderEmployeeId: baseWork.teamLeaderEmployeeId,
    meterStart: meterStart + 2, meterEnd: meterStart + 3 }, 201);
  assert.equal(outsideDiary.workCode, outside.displayCode);
  assert.notEqual(outsideDiary.displayCode, outside.displayCode);
  await api('POST', '/daily-reports/' + outsideDiary.id + '/confirm', headToken, { expectedVersion: outsideDiary.version }, 201);
  const linked = await api('POST', '/daily-reports', driverAuth.accessToken, { ...report, ...resource,
    clientRequestId: randomUUID(), assignmentId: work.id, assignmentVersion: work.version, reportDate: date,
    managementUnitId: cgl.id, jobId: item.jobId, operatorName: 'Tài xế theo phân công',
    workLocation: item.workLocation, outputUnit: item.outputUnit, teamLeaderEmployeeId: baseWork.teamLeaderEmployeeId }, 201);
  const diaryCode = withDiaryCode(linked).displayCode;
  assert.equal(linked.displayCode, diaryCode);
  assert.equal(linked.workCode, workCode);
  assert.notEqual(workCode, diaryCode);
  assert.ok(linked.id > outsideDiary.id, 'Diary order follows creation rather than assignment order');
  const book = await api('GET', '/daily-reports/plan/' + plan.id, planToken);
  assert.equal(book.items.find(row => row.id === linked.id).displayCode, diaryCode);
  const reportUrl = '/unit-dispatch/sheet-import/report?' + new URLSearchParams({ source: 'production', scope: 'page',
    fromDate: date, toDate: date, diaryCode });
  const reportHasDiary = async (url, id) => (await api('GET', url, adminToken)).rows.some(row => row.fleetDiary?.reportId === id);
  assert.equal(await reportHasDiary(reportUrl, linked.id), false);
  const diaryUrl = '/daily-reports/' + linked.id;
  await api('POST', diaryUrl + '/reject', headToken, { expectedVersion: linked.version, reason: 'Không trả lại tài xế' }, 409);
  assert.equal((await api('GET', diaryUrl, driverAuth.accessToken)).driverMayEdit, true);
  const driverReplacement = { ...report, ...resource, clientRequestId: linked.clientRequestId, assignmentId: work.id, assignmentVersion: work.version,
    reportDate: date, managementUnitId: cgl.id, jobId: item.jobId, operatorName: linked.valuesJson.operatorName,
    workLocation: item.workLocation, outputUnit: item.outputUnit, teamLeaderEmployeeId: baseWork.teamLeaderEmployeeId, actualOutput: 3 };
  const updated = await api('PUT', diaryUrl, driverAuth.accessToken, { ...driverReplacement, expectedVersion: linked.version, submit: false });
  assert.equal(updated.status, 'SUBMITTED_ON_TIME');
  assert.equal(updated.valuesJson.actualOutput, 3);
  assert.equal(updated.displayCode, diaryCode);
  const getDriverBatch = async () => (await api('GET', '/daily-reports/assignments?date=' + date, driverAuth.accessToken))
    .find(assignment => assignment.id === work.id).batchProgress;
  const beforeApproval = await getDriverBatch();
  assert.equal(beforeApproval.planCode, expected);
  assert.equal(beforeApproval.pendingQuantity, 3);
  assert.equal(beforeApproval.acceptedQuantity, 0);
  assert.equal(beforeApproval.progress, 0);
  assert.equal((await api('GET', workUrl, planToken)).displayStatus, 'ASSIGNED');
  await api('POST', diaryUrl + '/confirm', headToken, { expectedVersion: linked.version }, 409);
  const correction = { expectedVersion: updated.version, actualOutput: batch.targetQuantity * 1.1, reason: 'Đối chiếu' };
  await api('PUT', diaryUrl + '/correction', planToken, correction, 403);
  const corrected = await api('PUT', diaryUrl + '/correction', headToken, correction);
  assert.equal(corrected.valuesJson.lastEditorId, headId);
  assert.equal(corrected.valuesJson.reportedOutput, updated.valuesJson.actualOutput);
  const approved = await api('POST', diaryUrl + '/confirm', headToken, { expectedVersion: corrected.version }, 201);
  await api('PUT', diaryUrl + '/correction', headToken, { ...correction, expectedVersion: approved.version }, 409);
  assert.equal(await reportHasDiary(reportUrl, linked.id), true);
  assert.equal((await api('GET', workUrl, planToken)).displayStatus, 'COMPLETED');
  assert.equal((await api('GET', planUrl, planToken)).displayStatus, 'WORK_CREATED');
  const openBatch = await api('GET', batchUrl, planToken);
  assert.ok(Math.abs(openBatch.progress - 110) < 1e-6);
  const finishedBatch = await api('PUT', batchUrl + '/close', planToken, { expectedVersion: openBatch.version, closed: true, endDate: date, reason: 'Hoàn thành đợt kiểm thử' });
  assert.equal((await api('GET', planUrl, planToken)).displayStatus, 'COMPLETED');
  const reopen = { expectedVersion: approved.version, reason: 'Mở sổ kiểm thử' };
  await api('POST', diaryUrl + '/reopen', headToken, reopen, 403);
  const reopened = await api('POST', diaryUrl + '/reopen', adminToken, reopen, 201);
  assert.equal(reopened.displayCode, diaryCode);
  assert.equal(reopened.status, 'SUBMITTED_ON_TIME');
  assert.equal((await api('GET', workUrl, planToken)).displayStatus, 'ASSIGNED');
  assert.equal((await api('GET', planUrl, planToken)).displayStatus, 'WORK_CREATED');
  assert.equal((await api('GET', batchUrl, planToken)).progress, 0);
  assert.equal((await api('GET', diaryUrl, driverAuth.accessToken)).driverMayEdit, false);
  await api('PUT', diaryUrl, driverAuth.accessToken, { ...driverReplacement, expectedVersion: reopened.version }, 409);
  assert.equal(await reportHasDiary(reportUrl, linked.id), false);
  await api('PUT', diaryUrl + '/correction', adminToken, { actualOutput: 2, expectedVersion: reopened.version }, 403);
  const afterReopen = await api('PUT', diaryUrl + '/correction', headToken, { actualOutput: 2, expectedVersion: reopened.version });
  const closed = await api('POST', diaryUrl + '/confirm', headToken, { expectedVersion: afterReopen.version }, 201);
  assert.equal(closed.id, linked.id);
  assert.equal(closed.status, 'ACCEPTED');
  const afterApproval = await getDriverBatch();
  assert.equal(afterApproval.pendingQuantity, 0);
  assert.equal(afterApproval.acceptedQuantity, 2);
  assert.ok(Math.abs(afterApproval.progress - 2 / batch.targetQuantity * 100) < 1e-6);
  assert.equal((await api('GET', workUrl, planToken)).displayStatus, 'COMPLETED');
  assert.equal((await api('GET', planUrl, planToken)).displayStatus, 'WORK_CREATED');
  await api('PUT', batchUrl + '/close', planToken, { expectedVersion: finishedBatch.version, closed: false, reason: 'Mở lại đợt sau khi kiểm thử tỷ lệ' });

  const input = { work: { ...baseWork, clientRequestId: randomUUID(), startAt: date + 'T06:00:00+07:00', endAt: date + 'T07:00:00+07:00' },
    report: { ...report, meterStart: meterStart + 1, meterEnd: meterStart + 2 } };
  const second = { work: { ...input.work, title: 'San đường công vụ', clientRequestId: randomUUID(),
    startAt: date + 'T08:00:00+07:00', endAt: date + 'T09:00:00+07:00' },
    report: { ...input.report, meterStart: meterStart + 3, meterEnd: meterStart + 4 } };
  await api('POST', '/fleet-work/outside-plan', driverAuth.accessToken, { items: [input.work] }, 403);
  await api('POST', '/daily-reports/unplanned/batch', driverAuth.accessToken, { items: [input] }, 403);
  const [unplanned, secondSaved] = await api('POST', '/daily-reports/unplanned/batch', planToken, { items: [input, second] }, 201);
  assert.equal(secondSaved.diary.assignmentId, secondSaved.work.id);
  assert.notEqual(secondSaved.diary.displayCode, secondSaved.work.displayCode);
  assert.ok(secondSaved.diary.id > unplanned.diary.id);
  assert.equal(unplanned.diary.assignmentId, unplanned.work.id);
  assert.match(unplanned.work.displayCode, /^\d{9,}$/);
  assert.match(unplanned.diary.displayCode, /^\d{9,}$/);
  assert.equal((await api('POST', '/daily-reports/unplanned', planToken, input, 201)).diary.id, unplanned.diary.id);
  await api('POST', '/daily-reports/' + unplanned.diary.id + '/confirm', headToken, { expectedVersion: unplanned.diary.version }, 201);
  assert.equal(await reportHasDiary(reportUrl.replace(diaryCode, unplanned.diary.displayCode), unplanned.diary.id), true);
  assert.equal(await reportHasDiary(reportUrl.replace(diaryCode, outsideDiary.displayCode), outsideDiary.id), true);
  const approvedWithCode = (await api('GET', reportUrl, adminToken)).rows;
  assert.deepEqual(approvedWithCode.map(row => row.fleetDiary.reportId), [linked.id]);
  return { expected, workCode, diaryCode, date, linkedId: linked.id, driverAuth,
    assetCode: equipment.code, driverName: refs.drivers[0].fullName, leaderName: refs.teamLeaders[0].fullName };
};

module.exports.checkUnitCodeOrder = async ({ api, tx, adminToken, units, date }) => {
  const startAt = date + 'T06:00:00+07:00';
  const endAt = date + 'T07:00:00+07:00';
  const existingMeters = await tx.fleetDailyReport.findMany({ where: { vehicleId: { not: null } }, distinct: ['vehicleId'], select: { vehicleId: true } });
  const used = new Set(existingMeters.map(row => row.vehicleId));
  const inputs = [];
  for (const unit of units) {
    const query = new URLSearchParams({ managementUnitId: unit.id, startAt, endAt, availableOnly: '1' });
    let refs = await api('GET', '/fleet-work/context?' + query, adminToken);
    const vehicle = refs.assets.find(row => row.type === 'VEHICLE' && !used.has(row.id));
    assert.ok(vehicle && refs.drivers.length, 'Thiếu xe hoặc tài xế trống lịch trong ' + unit.name);
    if (!refs.teamLeaders.length) {
      const fallback = await tx.employeeRecord.findFirstOrThrow({ where: {
        complex: unit.complexCode, isTeamLeader: true, status: 'Đang làm việc',
        OR: [{ team: unit.name }, { team: unit.code }, { enterprise: unit.name }, { enterprise: unit.code }],
      } });
      await tx.employeeRecord.update({ where: { id: fallback.id }, data: { fullName: 'Đội trưởng kiểm thử · ' + unit.name } });
      refs = await api('GET', '/fleet-work/context?' + query, adminToken);
    }
    assert.ok(refs.teamLeaders.length, 'Thiếu đội trưởng trong ' + unit.name);
    used.add(vehicle.id);
    const job = refs.jobs.find(row => vehicle.allowedJobIds.includes(row.id)) || (!vehicle.allowedJobIds.length && refs.jobs[0]);
    assert.ok(job, 'Thiếu công việc phù hợp cho ' + vehicle.code);
    const outputUnit = job.metadataJson?.targetUnit || 'm³';
    const title = job.name + ' · đường nội bộ';
    const items = [{ key: randomUUID(), jobId: job.id, title, workLocation: 'Tuyến nội bộ ' + unit.name, startDate: date, expectedEndDate: date, outputUnit, targetQuantity: 20 }];
    const draft = { mode: 'manual', title: 'Kiểm tra cấp mã · ' + unit.name, clientRequestId: randomUUID(),
      managementUnitId: String(unit.id), itemsJson: JSON.stringify(items) };
    const plan = await api('POST', '/fleet-work-plans', adminToken, draft, 201);
    const reviewed = await api('PUT', '/fleet-work-plans/' + plan.id + '/review', adminToken, { items, expectedVersion: plan.version });
    assert.equal(plan.displayCode, withPlanCode(plan).displayCode);
    assert.equal(reviewed.displayCode, plan.displayCode);
    const batch = await tx.fleetWorkBatch.findFirstOrThrow({ where: { planId: plan.id } });
    inputs.push({ plan, unit, job, vehicle, items, batch, startAt, endAt, driver: refs.drivers[0], leader: refs.teamLeaders[0] });
  }
  for (const input of inputs) {
    const { batch, unit, job, vehicle, items, driver, leader } = input;
    const [item] = items;
    const work = await api('POST', '/fleet-work', adminToken, {
      clientRequestId: randomUUID(), batchId: batch.id, managementUnitId: unit.id,
      driverEmployeeId: driver.id, teamLeaderEmployeeId: leader.id, vehicleId: vehicle.id,
      jobId: job.id, title: item.title, workLocation: item.workLocation, outputUnit: item.outputUnit, plannedQuantity: 20, startAt, endAt,
    }, 201);
    assert.equal(work.displayCode, withWorkCode(work).displayCode);
    input.work = work;
  }
  for (const input of [...inputs].reverse()) {
    const { work, unit, job, vehicle, items, driver, leader } = input;
    const diary = await api('POST', '/daily-reports', adminToken, {
      clientRequestId: randomUUID(), assignmentId: work.id, assignmentVersion: work.version, managementUnitId: unit.id,
      reportDate: date, vehicleId: vehicle.id, teamLeaderEmployeeId: leader.id, operatorName: driver.fullName, jobId: job.id,
      workLocation: items[0].workLocation, outputUnit: items[0].outputUnit,
      meterType: 'HOURS', meterStart: 150, meterEnd: 151, actualHours: 1, idleHours: 0, actualOutput: 10, receivedFuel: 3, fuelRate: 4, submit: true,
    }, 201);
    assert.equal(diary.displayCode, withDiaryCode(diary).displayCode);
    assert.equal(diary.workCode, work.displayCode);
    input.diary = diary;
  }
  const [first, second] = inputs;
  assert.ok(first.plan.id < second.plan.id && first.work.id < second.work.id && second.diary.id < first.diary.id);
  assert.equal(new Set(inputs.flatMap(row => [row.plan.displayCode, row.work.displayCode, row.diary.displayCode])).size, 6);
  return inputs;
};

