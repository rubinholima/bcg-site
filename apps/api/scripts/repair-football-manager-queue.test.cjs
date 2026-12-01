const test = require('node:test');
const assert = require('node:assert/strict');
const { assessFootballManagerRepair } = require('./repair-football-manager-queue.cjs');

const eligible = {
  tenantSlug: 'boston-city-fc-brasil',
  departmentName: 'FUTEBOL',
  status: 'aguardando_financeiro',
  managerApproved: false,
  quotes: 0,
  invites: 0,
  orders: 0,
  receipt: false,
  financeEntries: 0,
};

test('aceita somente a requisição histórica elegível', () => {
  assert.equal(assessFootballManagerRepair(eligible).action, 'repair');
});

test('reconhece quem já está na fila sem nova gravação', () => {
  assert.equal(assessFootballManagerRepair({ ...eligible, status: 'aguardando_gerente' }).action, 'already');
});

test('recusa outro clube, outro departamento e outro status', () => {
  assert.equal(assessFootballManagerRepair({ ...eligible, tenantSlug: 'villa-nova-saf' }).reason, 'clube-diferente');
  assert.equal(assessFootballManagerRepair({ ...eligible, departmentName: 'NUTRICAO' }).reason, 'departamento-diferente');
  assert.equal(assessFootballManagerRepair({ ...eligible, status: 'enviada' }).reason, 'status-nao-autorizado');
});

test('recusa aprovação existente ou atividade posterior', () => {
  assert.equal(assessFootballManagerRepair({ ...eligible, managerApproved: true }).reason, 'ja-existe-aprovacao-do-gerente');
  assert.equal(assessFootballManagerRepair({ ...eligible, quotes: 1 }).reason, 'atividade-operacional-posterior');
  assert.equal(assessFootballManagerRepair({ ...eligible, orders: 1 }).reason, 'atividade-operacional-posterior');
  assert.equal(assessFootballManagerRepair({ ...eligible, receipt: true }).reason, 'atividade-operacional-posterior');
  assert.equal(assessFootballManagerRepair({ ...eligible, financeEntries: 1 }).reason, 'atividade-operacional-posterior');
});
