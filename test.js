'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { getEligibleDobras } = require('./server');

function csv(rows) {
  const header = ['DATA','MOTORISTA','VEICULO','DESTINO','SAÍDA_VEÍCULO_CD','PONTO_ON_MOT.','PONTO_OFF_MOT.'];
  return [header, ...rows].map(row => row.map(value => `"${String(value ?? '').replaceAll('"', '""')}"`).join(',')).join('\n');
}
function record({ date='02/01/26', driver='MARTINS', plate='AAA1A11', destination='069 - LOJA A', departure='06:10:00', on='05:13:00', off='14:14:00' } = {}) {
  return [date, driver, plate, destination, departure, on, off];
}

test('conta dobra quando jornada passa de 9h e há duas saídas produtivas', () => {
  const result = getEligibleDobras(csv([
    record({ departure: '06:10:00', plate: 'AAA1111' }),
    record({ departure: '10:20:00', plate: 'BBB2222' })
  ]), '2026-01');
  assert.deepEqual(result, [{ motorista: 'MARTINS', diasComDobra: 1, totalDobras: 1, dobrasPorDia: [{ data: '2026-01-02', dobras: 1 }] }]);
});

test('três saídas produtivas em um dia elegível contam duas dobras no mesmo dia', () => {
  const result = getEligibleDobras(csv([
    record({ departure: '06:10:00', plate: 'AAA1111' }),
    record({ departure: '10:20:00', plate: 'BBB2222' }),
    record({ departure: '13:40:00', plate: 'CCC3333' })
  ]));
  assert.deepEqual(result, [{ motorista: 'MARTINS', diasComDobra: 1, totalDobras: 2, dobrasPorDia: [{ data: '2026-01-02', dobras: 2 }] }]);
});

test('separa a quantidade de dias elegíveis do total de dobras por data', () => {
  const result = getEligibleDobras(csv([
    record({ date: '02/01/26', departure: '06:10:00', plate: 'AAA1111' }),
    record({ date: '02/01/26', departure: '10:20:00', plate: 'BBB2222' }),
    record({ date: '03/01/26', departure: '06:10:00', plate: 'CCC3333' }),
    record({ date: '03/01/26', departure: '10:20:00', plate: 'DDD4444' }),
    record({ date: '03/01/26', departure: '13:40:00', plate: 'EEE5555' })
  ]));
  assert.deepEqual(result, [{ motorista: 'MARTINS', diasComDobra: 2, totalDobras: 3, dobrasPorDia: [
    { data: '2026-01-02', dobras: 1 }, { data: '2026-01-03', dobras: 2 }
  ] }]);
});

test('não conta quando jornada tem exatamente 9 horas', () => {
  const result = getEligibleDobras(csv([
    record({ departure: '06:10:00', on: '05:00:00', off: '14:00:00' }),
    record({ departure: '10:20:00', plate: 'BBB2222', on: '05:00:00', off: '14:00:00' })
  ]));
  assert.deepEqual(result, []);
});

test('mais de um veículo sem duas saídas produtivas não gera dobra', () => {
  const result = getEligibleDobras(csv([
    record({ departure: '06:10:00', plate: 'AAA1111' }),
    record({ departure: '', plate: 'BBB2222', destination: '069 - LOJA B' })
  ]));
  assert.deepEqual(result, []);
});

test('saídas de CD, GB ou garagem não contam como saídas produtivas', () => {
  const result = getEligibleDobras(csv([
    record({ departure: '06:10:00', destination: '069 - LOJA A' }),
    record({ departure: '10:20:00', plate: 'BBB2222', destination: 'CD - GARAGEM' })
  ]));
  assert.deepEqual(result, []);
});

test('linhas duplicadas da mesma saída são deduplicadas', () => {
  const one = record({ departure: '06:10:00', plate: 'AAA1111' });
  const result = getEligibleDobras(csv([one, one, record({ departure: '10:20:00', plate: 'BBB2222' })]));
  assert.deepEqual(result, [{ motorista: 'MARTINS', diasComDobra: 1, totalDobras: 1, dobrasPorDia: [{ data: '2026-01-02', dobras: 1 }] }]);
});

test('conta jornada que atravessa a meia-noite', () => {
  const result = getEligibleDobras(csv([
    record({ date: '03/01/26', departure: '20:15:00', on: '19:00:00', off: '05:30:00', plate: 'AAA1111' }),
    record({ date: '03/01/26', departure: '23:10:00', on: '19:00:00', off: '05:30:00', plate: 'BBB2222' })
  ]));
  assert.deepEqual(result, [{ motorista: 'MARTINS', diasComDobra: 1, totalDobras: 1, dobrasPorDia: [{ data: '2026-01-03', dobras: 1 }] }]);
});

test('período limita o comparativo aos meses selecionados', () => {
  const result = getEligibleDobras(csv([
    record({ date: '02/01/26', departure: '06:10:00', plate: 'AAA1111' }),
    record({ date: '02/01/26', departure: '10:20:00', plate: 'BBB2222' }),
    record({ date: '02/02/26', departure: '06:10:00', plate: 'CCC3333' }),
    record({ date: '02/02/26', departure: '10:20:00', plate: 'DDD4444' })
  ]), '2026-02');
  assert.deepEqual(result, [{ motorista: 'MARTINS', diasComDobra: 1, totalDobras: 1, dobrasPorDia: [{ data: '2026-02-02', dobras: 1 }] }]);
});
