import { mapZaloMessage } from './zalo-message-map';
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
