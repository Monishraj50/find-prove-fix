// Device profiles used for responsive / cross-device testing.
module.exports = {
  desktop: { name: 'Desktop 1440', viewport: { width: 1440, height: 900 }, isMobile: false },
  tablet: { name: 'iPad (portrait)', viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  mobile: {
    name: 'Phone 390',
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  },
};
