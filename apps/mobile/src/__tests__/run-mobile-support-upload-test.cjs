const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../components/SupportControls.tsx'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
});

async function pickPhoto(platform, asset, FormDataImpl) {
  const uploads = [];
  const errors = [];
  const modules = {
    react: { useState: initial => [initial, () => {}] },
    'react/jsx-runtime': { jsx: (_type, props) => props, jsxs: (_type, props) => props },
    'react-native': {
      Platform: { OS: platform },
      StyleSheet: { create: styles => styles },
      Alert: { alert: (_title, message) => errors.push(message) },
    },
    'expo-image-picker': {
      launchImageLibraryAsync: async () => ({ canceled: false, assets: [asset] }),
      MediaTypeOptions: { Images: 'Images' },
    },
    'lucide-react-native': new Proxy({}, { get: () => () => null }),
    '@ticketshield/api-client': {
      MAX_SUPPORT_IMAGES: 4,
      supportApi: { uploadAttachment: async form => { uploads.push(form); return { url: 'attachment' }; } },
    },
    '@ticketshield/types': {
      SupportRequestStatus: {},
      SupportRequestCategory: {
        PaymentNotReflected: 0,
        TicketLockedWhileListing: 1,
        EmailNotReceived: 2,
        SellerPayoutInquiry: 3,
        BuyerRefundInquiry: 4,
        Other: 5,
      },
    },
    './AppText': {},
    '../theme': { theme: { colors: {} } },
  };
  const exports = {};
  new Function('require', 'exports', 'FormData', outputText)(name => {
    assert.ok(Object.hasOwn(modules, name), name);
    return modules[name];
  }, exports, FormDataImpl);
  await exports.usePhotos().button(false).onPress();
  return { uploads, errors };
}

test('Expo Web multipart contains the PNG bytes as a File', async () => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jpF0AAAAASUVORK5CYII=';
  const { uploads, errors } = await pickPhoto('web', { uri: 'data:image/png;base64,' + png }, FormData);
  assert.deepEqual(errors, []);
  assert.equal(uploads.length, 1);
  const photo = uploads[0].get('file');
  assert.ok(photo instanceof File);
  assert.equal(photo.type, 'image/png');
  assert.deepEqual(Buffer.from(await photo.arrayBuffer()), Buffer.from(png, 'base64'));
});

test('Android passes the native URI descriptor and rejects files above 5 MB', async () => {
  class NativeForm {
    append(field, value) { this[field] = value; }
  }
  const photo = { uri: 'file:///support.jpg', mimeType: 'image/jpeg' };
  const { uploads, errors } = await pickPhoto('android', photo, NativeForm);
  assert.deepEqual(errors, []);
  assert.deepEqual(uploads[0].file, { uri: photo.uri, type: 'image/jpeg', name: 'support.jpeg' });
  const oversized = await pickPhoto('android', { ...photo, fileSize: 5 * 1024 * 1024 + 1 }, NativeForm);
  assert.equal(oversized.uploads.length, 0);
  assert.match(oversized.errors[0], /5 MB/);
});
