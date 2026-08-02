function getAppBase() {
  const app = getApp();
  return app.globalData.backendBase;
}

function request(path, method = "GET", data) {
  return new Promise((resolve, reject) => {
    wx.request({
      url: `${getAppBase()}${path}`,
      method,
      data,
      timeout: 15000,
      success: (res) => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(res.data);
          return;
        }
        reject(new Error(res.data?.message || `请求失败: ${res.statusCode}`));
      },
      fail: (err) => reject(err)
    });
  });
}

module.exports = { request };
