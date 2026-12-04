import {
  contentDispositionAttachment,
  displayNameFromUploadFilename,
  isOpaqueStorageFilename,
} from './upload-display-name';

describe('original filename', () => {
  it('preserva espaços, acentos e extensão', () => {
    expect(displayNameFromUploadFilename('relatório final (1).mp4')).toBe('relatório final (1).mp4');
  });

  it('repara nome UTF-8 lido como latin1', () => {
    const mojibake = Buffer.from('ação.png', 'utf8').toString('latin1');
    expect(displayNameFromUploadFilename(mojibake)).toBe('ação.png');
  });

  it('aceita nomes iguais e ignora caminho', () => {
    expect(displayNameFromUploadFilename('C:\\pasta\\foto.jpg')).toBe('foto.jpg');
    expect(displayNameFromUploadFilename('foto.jpg')).toBe('foto.jpg');
  });

  it('não inventa nome quando o arquivo não tem nome', () => {
    expect(displayNameFromUploadFilename(undefined)).toBeNull();
    expect(displayNameFromUploadFilename('   ')).toBeNull();
  });

  it('reconhece chave uuid sem tratar como nome original', () => {
    expect(isOpaqueStorageFilename('3f1c2a70-6b1e-4c2a-9d0e-1a2b3c4d5e6f.mp4')).toBe(true);
    expect(isOpaqueStorageFilename('jogo final.mp4')).toBe(false);
  });

  it('monta download com unicode', () => {
    const header = contentDispositionAttachment('relatório.pdf');
    expect(header).toContain("filename*=UTF-8''");
    expect(header).toContain(encodeURIComponent('relatório.pdf'));
  });
});
