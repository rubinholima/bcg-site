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
];

export const PENDING_TEMPLATE_CATALOG = [
  { instrumentKind: 'professional_employment', clubModel: 'villa_nova', reason: 'A fonte é PDF e não vira DOCX sem perder timbre, logo e rodapé.' },
  { instrumentKind: 'signing_bonus', clubModel: 'villa_nova', reason: 'A fonte de luvas é PDF.' },
  { instrumentKind: 'image_rights', clubModel: 'villa_nova', reason: 'A fonte de imagem é PDF.' },
  { instrumentKind: 'performance_bonus', clubModel: 'villa_nova', reason: 'Não há modelo próprio de bônus de desempenho.' },
];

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
