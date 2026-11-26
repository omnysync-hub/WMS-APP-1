const fs = require('fs');
const paths = [
  'D:/WMS-APP 1/workman-bikes-mobile/node_modules/react-native-css-interop/dist/runtime/web/color-scheme.js',
  'D:/WMS-APP 1/workman-hvac-mobile/node_modules/react-native-css-interop/dist/runtime/web/color-scheme.js',
  'D:/WMS-APP 1/workman-mobile/node_modules/react-native-css-interop/dist/runtime/web/color-scheme.js',
];

for (const p of paths) {
  if (fs.existsSync(p)) {
    let code = fs.readFileSync(p, 'utf8');
    const needle = `throw new Error("Cannot manually set color scheme, as dark mode is type 'media'. Please use StyleSheet.setFlag('darkMode', 'class')");`;
    if (code.includes(needle)) {
      code = code.replace(needle, 'return; // Safely ignore manual set on media mode');
      fs.writeFileSync(p, code, 'utf8');
      console.log('Successfully patched:', p);
    } else {
      console.log('Already patched or needle not found in:', p);
    }
  }
}
