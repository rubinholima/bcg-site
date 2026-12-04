import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

export type DraftTemplateCatalogItem = {
  code: string;
  file: string;
  instrumentKind: string;
  clubModel: 'boston_city' | 'villa_nova';
  name: string;
  approvalStatus: 'draft';
};

export const DRAFT_TEMPLATE_CATALOG: DraftTemplateCatalogItem[] = [
  {
    code: 'boston-professional-employment',
    file: 'boston-professional-employment.docx',
    instrumentKind: 'professional_employment',
    clubModel: 'boston_city',
    name: 'Boston City — trabalho desportivo',
    approvalStatus: 'draft',
  },
  {
    code: 'boston-sports-formation',
    file: 'boston-sports-formation.docx',
    instrumentKind: 'sports_formation',
    clubModel: 'boston_city',
    name: 'Boston City — formação',
    approvalStatus: 'draft',
  },
  {
    code: 'boston-economic-rights-1',
    file: 'boston-economic-rights-assignment-1.docx',
    instrumentKind: 'economic_rights_assignment',
    clubModel: 'boston_city',
    name: 'Boston City — cessão de direitos econômicos, variante 1',
    approvalStatus: 'draft',
  },
  {
    code: 'boston-economic-rights-2',
    file: 'boston-economic-rights-assignment-2.docx',
    instrumentKind: 'economic_rights_assignment',
    clubModel: 'boston_city',
    name: 'Boston City — cessão de direitos econômicos, variante 2',
    approvalStatus: 'draft',
  },
  {
    code: 'boston-intermediation',
    file: 'boston-intermediation-exclusivity.docx',
    instrumentKind: 'intermediation_exclusivity',
    clubModel: 'boston_city',
    name: 'Boston City — intermediação e exclusividade',
    approvalStatus: 'draft',
  },
  {
    code: 'villa-professional-employment',
    file: 'villa-professional-employment.docx',
    instrumentKind: 'professional_employment',
    clubModel: 'villa_nova',
    name: 'Villa Nova — trabalho desportivo (rascunho)',
    approvalStatus: 'draft',
  },
  {
    code: 'villa-signing-bonus',
    file: 'villa-signing-bonus.docx',
    instrumentKind: 'signing_bonus',
    clubModel: 'villa_nova',
    name: 'Villa Nova — luvas (rascunho)',
    approvalStatus: 'draft',
  },
  {
    code: 'villa-image-rights',
    file: 'villa-image-rights.docx',
    instrumentKind: 'image_rights',
    clubModel: 'villa_nova',
    name: 'Villa Nova — direito de imagem (rascunho)',
    approvalStatus: 'draft',
  },
  {
    code: 'villa-performance-bonus',
    file: 'villa-performance-bonus.docx',
    instrumentKind: 'performance_bonus',
    clubModel: 'villa_nova',
    name: 'Villa Nova — metas e bonificações (rascunho)',
    approvalStatus: 'draft',
  },
];

export const PENDING_TEMPLATE_CATALOG: Array<{ instrumentKind: string; clubModel: string; reason: string }> = [];

export function readDraftTemplate(file: string): Buffer {
  const candidates = [
    join(__dirname, 'draft-templates', file),
    join(process.cwd(), 'src/athlete-contracts/draft-templates', file),
    join(process.cwd(), 'dist/athlete-contracts/draft-templates', file),
  ];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) throw new Error('Modelo draft não encontrado.');
  return readFileSync(found);
}
