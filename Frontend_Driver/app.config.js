const { env } = require('node:process');

module.exports = ({ config }) => {
  if (env.APP_ENV !== 'test') return config;
  const apiBaseUrl = 'https://cogioi.thacoagri.com.vn/api';
  if (env.EXPO_PUBLIC_API_BASE_URL && env.EXPO_PUBLIC_API_BASE_URL !== apiBaseUrl) {
    throw new Error('Unexpected test API. Check EXPO_PUBLIC_API_BASE_URL.');
  }
  return {
    ...config,
    name: 'THACO AGRI Driver Test',
    scheme: 'thacoagri-driver-test',
    android: { ...config.android, package: 'com.thacoagri.driver.test' },
    extra: { ...config.extra, apiBaseUrl },
    plugins: config.plugins.filter(plugin => plugin !== './withFleetTls'),
  };
};
