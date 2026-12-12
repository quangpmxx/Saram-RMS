import { mapSyncedMessage, mapZaloMessage } from './zalo-message-map';
import { pgConnectionString } from './zalo-channel';

describe('mapZaloMessage', () => {
  it('chữ', () => {
    expect(mapZaloMessage({ msgType: 'webchat', content: 'Chào chị' })).toEqual(
      {
        kind: 'text',
        text: 'Chào chị',
        attachment: null,
        preview: 'Chào chị',
      },
    );
  });

  it('ảnh, tệp, sticker, liên kết, loại chưa hỗ trợ', () => {
    expect(
      mapZaloMessage({
        msgType: 'chat.photo',
        content: {
          href: 'https://a/1.jpg',
          thumb: 'https://a/t.jpg',
          title: '',
        },
      }),
    ).toMatchObject({
      kind: 'image',
      attachment: { url: 'https://a/1.jpg', thumb: 'https://a/t.jpg' },
      preview: '[Ảnh]',
    });
    expect(
      mapZaloMessage({
        msgType: 'share.file',
        content: {
          href: 'https://a/cv.pdf',
          title: 'cv.pdf',
          params: '{"fileSize":"2048","fileExt":"pdf"}',
        },
      }),
    ).toMatchObject({
      kind: 'file',
      attachment: { url: 'https://a/cv.pdf', name: 'cv.pdf', size: 2048 },
      preview: '[Tệp] cv.pdf',
    });
    expect(
      mapZaloMessage({ msgType: 'chat.sticker', content: { id: 1 } }).kind,
    ).toBe('sticker');
    expect(
      mapZaloMessage({
        msgType: 'chat.recommended',
        content: { href: 'https://saramvina.com', title: 'Việc làm' },
      }),
    ).toMatchObject({ kind: 'link', text: 'Việc làm' });
    expect(mapZaloMessage({ msgType: 'chat.voice', content: {} }).kind).toBe(
      'other',
    );
  });
});

describe('pgConnectionString', () => {
  it('bỏ tham số schema của Prisma, giữ tham số khác', () => {
    expect(pgConnectionString('postgres://u:p@h/db?schema=public')).toBe(
      'postgres://u:p@h/db',
    );
    expect(
      pgConnectionString('postgres://u:p@h/db?schema=public&sslmode=require'),
    ).toBe('postgres://u:p@h/db?sslmode=require');
  });
});

describe('mapSyncedMessage (tin đồng bộ từ điện thoại)', () => {
  it('chữ, ảnh, tệp, tin thoại', () => {
    expect(mapSyncedMessage({ msgType: 1, content: 'Chào bạn' })).toMatchObject(
      { kind: 'text', text: 'Chào bạn' },
    );
    expect(
      mapSyncedMessage({
        msgType: 2,
        content: '',
        meta: {
          attachs: [{ href: 'https://x/a.jpg', thumb: 'https://x/t.jpg' }],
        },
      }).kind,
    ).toBe('image');
    expect(
      mapSyncedMessage({
        msgType: 0,
        content: '',
        meta: {
          attachs: [
            {
              href: 'https://x/f',
              title: 'cv.pdf',
              params: '{"fileSize":"10"}',
            },
          ],
        },
      }),
    ).toMatchObject({ kind: 'file', attachment: { name: 'cv.pdf', size: 10 } });
    expect(mapSyncedMessage({ msgType: 3, content: '' }).kind).toBe('other');
  });
});
