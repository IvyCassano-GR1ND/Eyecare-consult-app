function appendRecord(consultation, text) {
  const next = JSON.parse(JSON.stringify(consultation));
  next.records = Array.isArray(next.records) ? next.records : [];
  next.records.push({
    id: `record-${Date.now()}`,
    text,
    time: new Date().toLocaleString('zh-CN')
  });
  return next;
}

function toggleArchive(consultation) {
  const next = JSON.parse(JSON.stringify(consultation));
  next.archived = !Boolean(next.archived);
  return next;
}

module.exports = {
  appendRecord,
  toggleArchive
};
