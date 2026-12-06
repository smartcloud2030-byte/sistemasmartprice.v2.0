import assert from 'node:assert';
import { parseCnpjResponse, parseCnpjResponseEstruturado, nomeDaRua, escolherCep, corrigirCepTomador } from './cnpjLookup';

// Campos e formato conferidos contra a BrasilAPI real
// (GET https://brasilapi.com.br/api/cnpj/v1/{cnpj}) em 2026-07-28.
function extractsNameAddressAndPhoneFromABrasilApiResponse() {
  const raw = {
    nome_fantasia: 'Farmacia Exemplo',
    razao_social: 'FARMACIA EXEMPLO LTDA',
    descricao_tipo_de_logradouro: 'RUA',
    logradouro: 'DAS FLORES',
    numero: '123',
    bairro: 'CENTRO',
    municipio: 'TERESINA',
    uf: 'PI',
    ddd_telefone_1: '8699990000',
  };
  const data = parseCnpjResponse(raw);
  assert.strictEqual(data.nome, 'Farmacia Exemplo');
  assert.strictEqual(data.endereco, 'RUA DAS FLORES, 123 - CENTRO - TERESINA - PI');
  assert.strictEqual(data.telefone, '(86) 9999-0000');
}

function fallsBackToRazaoSocialWhenNomeFantasiaIsEmpty() {
  const raw = {
    nome_fantasia: '',
    razao_social: 'FARMACIA EXEMPLO LTDA',
    logradouro: '', numero: '', bairro: '', municipio: '', uf: '',
    ddd_telefone_1: '',
  };
  const data = parseCnpjResponse(raw);
  assert.strictEqual(data.nome, 'FARMACIA EXEMPLO LTDA');
}

function handlesMissingFieldsWithoutThrowing() {
  const data = parseCnpjResponse({});
  assert.strictEqual(data.nome, '');
  assert.strictEqual(data.endereco, '');
  assert.strictEqual(data.telefone, '');
}

function formatsANineDigitCellphoneNumber() {
  const raw = { nome_fantasia: 'X', logradouro: '', numero: '', bairro: '', municipio: '', uf: '', ddd_telefone_1: '86999990000' };
  const data = parseCnpjResponse(raw);
  assert.strictEqual(data.telefone, '(86) 99999-0000');
}

function extractsStructuredAddressFromABrasilApiResponse() {
  const raw = {
    nome_fantasia: 'Farmacia Exemplo',
    razao_social: 'FARMACIA EXEMPLO LTDA',
    email: 'contato@exemplo.com.br',
    descricao_tipo_de_logradouro: 'RUA',
    logradouro: 'DAS FLORES',
    numero: '123',
    complemento: 'SALA 2',
    bairro: 'CENTRO',
    municipio: 'TERESINA',
    uf: 'PI',
    cep: '64000000',
    codigo_municipio_ibge: 2211001,
    ddd_telefone_1: '8699990000',
  };
  const data = parseCnpjResponseEstruturado(raw);
  assert.strictEqual(data.nome, 'Farmacia Exemplo');
  assert.strictEqual(data.email, 'contato@exemplo.com.br');
  assert.strictEqual(data.telefone, '(86) 9999-0000');
  assert.strictEqual(data.endereco.xLgr, 'RUA DAS FLORES');
  assert.strictEqual(data.endereco.nro, '123');
  assert.strictEqual(data.endereco.xCpl, 'SALA 2');
  assert.strictEqual(data.endereco.xBairro, 'CENTRO');
  assert.strictEqual(data.endereco.cMun, '2211001');
  assert.strictEqual(data.endereco.cep, '64000000');
  assert.strictEqual(data.endereco.uf, 'PI');
}

function handlesMissingFieldsInStructuredAddressWithoutThrowing() {
  const data = parseCnpjResponseEstruturado({});
  assert.strictEqual(data.nome, '');
  assert.strictEqual(data.email, '');
  assert.strictEqual(data.endereco.xLgr, '');
  assert.strictEqual(data.endereco.cMun, '');
  assert.strictEqual(data.endereco.cep, '');
}

// Resultados reais do ViaCEP (2026-12-06) pras filiais da Zanol e Thomaz em
// Canaã dos Carajás-PA, cujo CEP na Receita (68537-000) não existe mais.
const RIO_BRANCO = [
  { cep: '68354-127', logradouro: 'Rua Rio Branco', bairro: 'Alto Bonito I', ibge: '1502152' },
  { cep: '68354-461', logradouro: 'Rua Rio Branco', bairro: 'Via Oeste', ibge: '1502152' },
  { cep: '68352-049', logradouro: 'Rua Lírio Branco', bairro: 'Jardim Florido', ibge: '1502152' },
  { cep: '68356-121', logradouro: 'Avenida Rio Branco', bairro: 'Novo Horizonte', ibge: '1502152' },
];
const WEYNE = [
  { cep: '68350-369', logradouro: 'Avenida Weyne Cavalcante', bairro: 'Vale dos Sonhos I', ibge: '1502152' },
  { cep: '68350-061', logradouro: 'Avenida Weyne Cavalcante', bairro: 'Centro', ibge: '1502152' },
];

function limpaNomeDaRua() {
  assert.strictEqual(nomeDaRua('WEYNE CAVALCANTE SETOR 002 QUADRA 001'), 'WEYNE CAVALCANTE');
  assert.strictEqual(nomeDaRua('Avenida Rio Branco'), 'RIO BRANCO');
  assert.strictEqual(nomeDaRua('Rua Lírio Branco'), 'LIRIO BRANCO');
}

function escolheCepPelaRuaEBairro() {
  assert.strictEqual(escolherCep(RIO_BRANCO, 'RUA RIO BRANCO', 'NOVO HORIZONTE', '1502152'), '68356121');
  assert.strictEqual(escolherCep(WEYNE, 'WEYNE CAVALCANTE SETOR 002 QUADRA 001', 'CENTRO', '1502152'), '68350061');
  // Sem bairro que bata e várias ruas iguais: não chuta
  assert.strictEqual(escolherCep(RIO_BRANCO, 'RIO BRANCO', 'BAIRRO INVENTADO', '1502152'), '');
  // Outra cidade: ignora
  assert.strictEqual(escolherCep(WEYNE, 'WEYNE CAVALCANTE', 'CENTRO', '2211001'), '');
}

function resposta(corpo: any) {
  return Promise.resolve({ ok: true, json: () => Promise.resolve(corpo) } as Response);
}

async function trocaCepInexistente() {
  const dados = {
    nome: 'DROGARIAS ULTRA POPULAR', email: '', telefone: '', municipio: 'CANAA DOS CARAJAS',
    endereco: { xLgr: 'RIO BRANCO', nro: '012', xCpl: '', xBairro: 'NOVO HORIZONTE', cMun: '1502152', cep: '68537000', uf: 'PA' },
  };
  const urls: string[] = [];
  const corrigido = await corrigirCepTomador(dados, (u) => {
    urls.push(u);
    return u.includes('/68537000/') ? resposta({ erro: 'true' }) : resposta(RIO_BRANCO);
  });
  assert.strictEqual(corrigido.endereco.cep, '68356121');
  assert.ok(urls[1].includes('/PA/CANAA%20DOS%20CARAJAS/RIO%20BRANCO/'));
}

async function mantemCepQueExiste() {
  const dados = {
    nome: 'X', email: '', telefone: '', municipio: 'TERESINA',
    endereco: { xLgr: 'RUA A', nro: '1', xCpl: '', xBairro: 'CENTRO', cMun: '2211001', cep: '64000020', uf: 'PI' },
  };
  const corrigido = await corrigirCepTomador(dados, () => resposta({ cep: '64000-020' }));
  assert.strictEqual(corrigido.endereco.cep, '64000020');
}


(async () => {
try {
  extractsNameAddressAndPhoneFromABrasilApiResponse();
  fallsBackToRazaoSocialWhenNomeFantasiaIsEmpty();
  handlesMissingFieldsWithoutThrowing();
  formatsANineDigitCellphoneNumber();
  extractsStructuredAddressFromABrasilApiResponse();
  handlesMissingFieldsInStructuredAddressWithoutThrowing();
  limpaNomeDaRua();
  escolheCepPelaRuaEBairro();
  await trocaCepInexistente();
  await mantemCepQueExiste();
  console.log('PASS: todos os testes de cnpjLookup passaram');
} catch (err: any) {
  console.error('FAIL:', err.message);
  process.exit(1);
}
})();
