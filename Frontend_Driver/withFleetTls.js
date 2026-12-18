const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');

module.exports = function withFleetTls(config) {
  if (!fs.existsSync(path.join(__dirname, 'fleet_ca.crt'))) return config;
  const url = new URL(process.env.EXPO_PUBLIC_API_BASE_URL || config.extra.apiBaseUrl);
  if (url.protocol !== 'https:') throw new Error('Fleet requires HTTPS');
  config = withAndroidManifest(config, mod => {
    mod.modResults.manifest.application[0].$['android:networkSecurityConfig'] = '@xml/fleet_network_security';
    return mod;
  });
  return withDangerousMod(config, ['android', mod => {
    const res = path.join(mod.modRequest.platformProjectRoot, 'app/src/main/res');
    for (const dir of ['raw', 'xml']) fs.mkdirSync(path.join(res, dir), { recursive: true });
    fs.copyFileSync(path.join(__dirname, 'fleet_ca.crt'), path.join(res, 'raw/fleet_ca.crt'));
    fs.writeFileSync(path.join(res, 'xml/fleet_network_security.xml'), `<network-security-config>
  <domain-config cleartextTrafficPermitted="false">
    <domain includeSubdomains="false">${url.hostname}</domain>
    <trust-anchors>
      <certificates src="@raw/fleet_ca"/>
    </trust-anchors>
  </domain-config>
</network-security-config>
`);
    return mod;
  }]);
};
