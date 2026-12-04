import { BadRequestException } from '@nestjs/common';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { ambiguousAmountPlaceholders, fillDocxTemplate, listPlaceholders, readZip, writeZip } from './contract-docx.util';
import { buildDocumentValues, formationScholarship, missingDocumentValues } from './contract-document-data.util';
import { assertTermsMutable } from './contract-workflow.util';
import { DRAFT_TEMPLATE_CATALOG } from './draft-template-catalog';

function docxWith(xml: string): Buffer {
  return writeZip([
    { name: 'word/document.xml', data: Buffer.from(`<w:document><w:t>${xml}</w:t></w:document>`) },
  ]);
}

describe('geração do contrato', () => {
  it('preenche o DOCX com os dados estruturados e as parcelas', () => {
    const source = docxWith('{{athlete.fullName}} {{#installments}}{{item.dueDate}} {{item.amount}}{{/installments}}');
    const filled = fillDocxTemplate(
      source,
      buildDocumentValues({ athlete: { fullName: 'Atleta Teste' }, contract: { monthlyAmount: 1000 } }),
      { installments: [{ dueDate: '2026-03-10', amount: '1000' }] },
    );
    const text = readZip(filled).map((entry) => entry.data.toString('utf8')).join('');
    expect(text).toContain('Atleta Teste');
    expect(text).toContain('2026-03-10');
    expect(text).not.toContain('{{athlete.fullName}}');
  });

  it('não inventa bolsa e aponta campo ausente', () => {
    expect(formationScholarship(undefined)).toBeNull();
    const values = buildDocumentValues({ athlete: { fullName: 'Atleta Teste' }, contract: {} });
    expect(missingDocumentValues(['athlete.fullName', 'athlete.cpf'], values)).toEqual(['athlete.cpf']);
  });

  it('repete o mesmo valor e separa os campos financeiros', () => {
    expect(ambiguousAmountPlaceholders(['contract.monthlySalary', 'contract.monthlySalary'])).toBe(false);
    expect(ambiguousAmountPlaceholders(['contract.amount', 'contract.amount'])).toBe(false);
    expect(ambiguousAmountPlaceholders(['contract.unclassifiedAmount'])).toBe(true);
    const values = buildDocumentValues({
      contract: { instrumentKind: 'professional_employment', monthlyAmount: 1000, indemnificationAmount: 2500 },
    });
    const source = docxWith(
      '{{contract.monthlySalary}} {{contract.monthlySalaryWords}} {{contract.monthlySalary}} {{contract.indemnificationAmount}} {{contract.indemnificationAmountWords}}',
    );
    const text = readZip(fillDocxTemplate(source, values)).map((entry) => entry.data.toString('utf8')).join('');
    expect(text.match(/1\.000,00/g)).toHaveLength(2);
    expect(text).toContain('mil reais');
    expect(text).toContain('2.500,00');
    expect(text).toContain('dois mil e quinhentos reais');
    expect(text).not.toContain('{{contract.monthlySalary}}');
  });

  it('mantém os rascunhos sem CPF e com os campos canônicos', () => {
    const dir = join(__dirname, 'draft-templates');
    const files = readdirSync(dir).filter((name) => name.endsWith('.docx'));
    expect(files.sort()).toEqual(DRAFT_TEMPLATE_CATALOG.map((item) => item.file).sort());
    expect(DRAFT_TEMPLATE_CATALOG.every((item) => item.approvalStatus === 'draft')).toBe(true);
    const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    for (const file of files) {
      const entries = readZip(readFileSync(join(dir, file)));
      const text = entries.map((entry) => entry.data.toString('utf8')).join('\n');
      expect(text).not.toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}/);
      expect(text).not.toContain('contract.unclassifiedAmount');
    }
    const villa = readZip(readFileSync(join(dir, 'villa-professional-employment.docx')));
    const villaNames = villa.map((entry) => entry.name);
    const villaText = villa.map((entry) => entry.data.toString('utf8')).join('\n');
    expect(villaNames).toEqual(expect.arrayContaining(['word/header1.xml', 'word/media/image1.png']));
    expect((fold(villaText).match(/clausula/g) ?? []).length).toBe(20);
    expect(villaText).toContain('contract.monthlySalary');
    expect(villaText).toContain('contract.imageRights');
    expect(villaText).toContain('contract.signingBonusTotal');
    expect(villaText).toContain('contract.installmentAmount');
    expect(villaText).toContain('contract.indemnificationAmount');
    for (const file of ['villa-image-rights.docx', 'villa-signing-bonus.docx']) {
      const names = readZip(readFileSync(join(dir, file))).map((entry) => entry.name);
      expect(names).toEqual(expect.arrayContaining(['word/header1.xml', 'word/media/image1.png']));
    }
    const formation = readZip(readFileSync(join(dir, 'boston-sports-formation.docx')));
    const formationText = formation.map((entry) => entry.data.toString('utf8')).join('\n');
    expect(formation.map((entry) => entry.name)).toEqual(expect.arrayContaining(['word/header1.xml', 'word/media/image1.png']));
    for (const field of [
      'contract.scholarshipSub13Year1',
      'contract.scholarshipSub13Year2',
      'contract.scholarshipSub15Year1',
      'contract.scholarshipSub15Year2',
      'contract.scholarshipSub17Year1',
      'contract.scholarshipSub17Year2',
      'contract.scholarshipSub20',
      'contract.formationCostMonthly',
      'contract.indemnificationAmount',
    ]) {
      expect(formationText).toContain(field);
    }
    expect(formationText).not.toContain('{{contract.amount}}');
    expect(formationText).not.toContain('{{contract.scholarshipMonthly}}');
  });
});

describe('contrato histórico assinado', () => {
  it('bloqueia alteração direta mesmo sem etapa nova', () => {
    expect(() => assertTermsMutable({ signatureStatus: 'SIGNED' })).toThrow(BadRequestException);
    expect(() => assertTermsMutable({ signatureStatus: 'PENDING', workflowStage: 'draft' })).not.toThrow();
  });
});
