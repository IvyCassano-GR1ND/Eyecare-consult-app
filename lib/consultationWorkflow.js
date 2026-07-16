function shouldCloseConsultation(agreedCount, targetCount) {
  return agreedCount >= targetCount;
}

function getTargetInviteCount(consultation) {
  const departmentTotal = (consultation.requiredDepartments || []).reduce((sum, item) => sum + Number(item.count || 0), 0);
  const fallback = Number(consultation.requestedDoctorCount || 3);
  return Math.max(departmentTotal || fallback, fallback);
}

function getNextRoundInviteCount(consultation) {
  const targetCount = getTargetInviteCount(consultation);
  if (targetCount > 0) {
    return Math.max(1, targetCount - (consultation.agreedCount || 0));
  }
  return 1;
}

module.exports = {
  shouldCloseConsultation,
  getNextRoundInviteCount,
  getTargetInviteCount
};
