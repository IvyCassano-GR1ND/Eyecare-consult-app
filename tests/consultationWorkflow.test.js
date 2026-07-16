const test = require('node:test');
const assert = require('node:assert/strict');
const { shouldCloseConsultation, getNextRoundInviteCount, getTargetInviteCount } = require('../lib/consultationWorkflow');

test('should close once agreed count reaches target', () => {
  assert.equal(shouldCloseConsultation(3, 3), true);
  assert.equal(shouldCloseConsultation(2, 3), false);
});

test('next round count follows rejected and timeout count size', () => {
  const consultation = {
    requestedDoctorCount: 3,
    rejectedCount: 1,
    timeoutCount: 2
  };
  assert.equal(getNextRoundInviteCount(consultation), 3);
});

test('target invite count respects department requirement rows', () => {
  const consultation = {
    requestedDoctorCount: 3,
    requiredDepartments: [
      { department: '眼底病', count: 2 },
      { department: '青光眼', count: 1 },
      { department: '角膜病', count: 1 }
    ]
  };
  assert.equal(getTargetInviteCount(consultation), 4);
});
