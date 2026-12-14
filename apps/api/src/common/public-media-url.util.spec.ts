import { resolvePublicMediaUrl } from './public-media-url.util';

describe('resolvePublicMediaUrl', () => {
  const stored = 'https://bucket.s3.amazonaws.com/media/jogadores/foto.jpg';

  it('entrega a foto cadastrada no endereço público, como o perfil do atleta', () => {
    expect(resolvePublicMediaUrl(stored)).toBe(
      'https://www.bostoncitygroup.biz/media/jogadores/foto.jpg',
    );
  });

  it('mantém vazio quando não há foto cadastrada', () => {
    expect(resolvePublicMediaUrl(null)).toBe('');
    expect(resolvePublicMediaUrl('   ')).toBe('');
  });
});
