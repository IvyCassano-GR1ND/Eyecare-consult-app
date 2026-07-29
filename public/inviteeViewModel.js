(function(root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.InviteeViewModel = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  function getPendingInviteEntries(entries) {
    return (entries || []).filter((item) =>
      item.status === 'pending' ||
      item.note === '即将超时' ||
      item.note === '超时未回'
    );
  }

  function getHandledInviteEntries(entries) {
    return (entries || []).filter((item) =>
      item.status === 'P' ||
      item.status === 'M' ||
      item.note === '已同意' ||
      item.note === '已拒绝' ||
      item.note === '已撤销'
    );
  }

  return {
    getPendingInviteEntries,
    getHandledInviteEntries
  };
});
