// The website serves this app under a path (web/Dockerfile sets APP_BASE_PATH=/app). Native builds
// and the e2e suites leave it unset and use app.json as it is.
module.exports = ({ config }) => {
  const baseUrl = process.env.APP_BASE_PATH;
  return baseUrl ? { ...config, experiments: { ...config.experiments, baseUrl } } : config;
};
