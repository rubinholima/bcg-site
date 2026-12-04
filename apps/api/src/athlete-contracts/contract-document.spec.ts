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

  it('mantém os rascunhos sem CPF', () => {
    const dir = join(__dirname, 'draft-templates');
    const files = readdirSync(dir).filter((name) => name.endsWith('.docx'));
    expect(files.sort()).toEqual(DRAFT_TEMPLATE_CATALOG.map((item) => item.file).sort());
    for (const file of files) {
      const text = readZip(readFileSync(join(dir, file))).map((entry) => entry.data.toString('utf8')).join('\n');
      expect(text).not.toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}/);
    }
  });
});

describe('contrato histórico assinado', () => {
  it('bloqueia alteração direta mesmo sem etapa nova', () => {
    expect(() => assertTermsMutable({ signatureStatus: 'SIGNED' })).toThrow(BadRequestException);
    expect(() => assertTermsMutable({ signatureStatus: 'PENDING', workflowStage: 'draft' })).not.toThrow();
  });
});
