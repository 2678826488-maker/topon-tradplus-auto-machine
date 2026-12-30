import test from 'node:test';
import assert from 'node:assert/strict';
import { projectKey, projectKeys, resolveProject, matchesProjectTitle, rankSourceApps, copyPlacementRules, resultBlock, DEFAULT_TRADPLUS, SYSTEM_UNIT_PRESETS, presetUnits, planHash } from '../src/planning.mjs';
import { assessBot, assessIdentity } from '../src/safe-cli.mjs';

// Every value in this file is synthetic; tests never inspect local business data.
test('project matching uses exact code with any city annotation or no annotation', () => {
  const fields = { '正式包名': 'invalid.synthetic.fixture', '商店url': 'https://example.invalid/store' };
  const columns = [{ title: 'FR900（深圳）', fields }];
  assert.equal(resolveProject(columns, 'fr900').name, 'FR900');
  assert.throws(() => resolveProject([...columns, {title:'FR900（北京）',fields}], 'FR900'), /PROJECT_AMBIGUOUS/);
  assert.throws(() => resolveProject(columns, 'FR90'), /PROJECT_NOT_FOUND/);
  for(const title of ['RM900','rm900（上海）',' RM900 (任意备注) '])assert.equal(matchesProjectTitle(title,'RM900'),true);
  for(const title of ['RM9000','RM900B','RM90','FR900','RM900 unrelated'])assert.equal(matchesProjectTitle(title,'RM900'),false);
});
test('all material worksheet project families accept one exact project code',()=>{
 for(const code of ['RM900','FR900','PT-RL900','R3900','RMI900','VD900','RQ900','RM900B']){
  assert.equal(projectKey(code.toLowerCase()),code);
  assert.equal(matchesProjectTitle(code+'（任意备注）',code),true);
  assert.equal(matchesProjectTitle(code+'X（任意备注）',code),false);
 }
 assert.throws(()=>projectKey('RM900、RM901'),/PROJECT_INVALID/);
});
test('batch parser accepts Chinese and English separators, fullwidth text, shorthand and rejects duplicates',()=>{
 for(const separator of [',','，','、',';','；','/','／','|','｜',' ','　','\n','·','•','\\','＼','和','且','与','及','以及','&','＆','and']){
  assert.deepEqual(projectKeys(`ＲＭ９００${separator}RM901`),['RM900','RM901']);
 }
 assert.deepEqual(projectKeys('RM900 901B'),['RM900','RM901B']);
 assert.deepEqual(projectKeys('PT-RL900 901'),['PT-RL900','PT-RL901']);
 assert.deepEqual(projectKeys('R3900 901'),['R3900','R3901']);
 assert.deepEqual(projectKeys('BAND900'),['BAND900']);
 assert.deepEqual(projectKeys('BAND900ANDRM901'),['BAND900','RM901']);
 assert.throws(()=>projectKeys('RM900、RM900'),/PROJECT_DUPLICATE/);
 assert.throws(()=>projectKeys('RM900、bad-value'),/PROJECT_INVALID/);
 assert.throws(()=>projectKeys('RM900 RM901 RM902 RM903 RM904 RM905 RM906 RM907 RM908 RM909 RM910'),/PROJECT_BATCH_TOO_LARGE/);
});
test('source order suggests nearest prefix but does not choose or mutate', () => {
  const apps = [{ name: 'RM900' }, { name: 'FR905' }, { name: 'FR899' }, { name: 'FR901' }];
  const before = structuredClone(apps);
  assert.deepEqual(rankSourceApps(apps, 'FR900').map(x => x.name), ['FR899', 'FR901', 'FR905', 'RM900']);
  assert.deepEqual(apps, before);
});
test('group copy preserves rules and strips network credentials and source identifiers', () => {
  const input = [{ name: 'test-inter', format: 'interstitial', sourceAppId: 'SYNTHETIC_OLD', networks: [{ key: 'SYNTHETIC_SECRET' }], trafficGroups: [
    { name: '默认', isDefault: true, priority: 0, conditions: [], id: 'SYNTHETIC_GROUP' },
    { name: '合成地区', isDefault: false, priority: 1, conditions: [{ field: 'country', operator: 'in', values: ['SYNTHETIC_COUNTRY'], secret: 'SYNTHETIC_SECRET' }], sources: ['SYNTHETIC_PID'] },
  ] }];
  const copy = copyPlacementRules(input);
  assert.equal(copy[0].trafficGroups[1].conditions[0].values[0], 'SYNTHETIC_COUNTRY');
  assert.doesNotMatch(JSON.stringify(copy), /SYNTHETIC_SECRET|SYNTHETIC_PID|SYNTHETIC_GROUP|SYNTHETIC_OLD/);
  copy[0].trafficGroups[1].conditions[0].values.push('SYNTHETIC_OTHER');
  assert.equal(input[0].trafficGroups[1].conditions[0].values.length, 1);
});
test('unverified traffic rules cannot silently downgrade to default groups', () => {
  assert.throws(() => copyPlacementRules([{ name: 'x', format: 'interstitial', trafficGroups: [] }]), /DEFAULT_GROUP_NOT_UNIQUE/);
  assert.throws(() => copyPlacementRules([{ name: 'x', format: 'interstitial', trafficGroups: [{ name: 'x', isDefault: true, priority: 0, conditions: [{ field: 'unknown', operator: 'in', values: ['x'] }] }] }]), /DEFAULT_GROUP_INVALID/);
});
test('dynamic result template keeps platform IDs aligned and leaves adjust empty', () => {
  const units = ['a', 'b', 'c', 'd', 'e'].map(name => ({ name, id: `SYNTHETIC_${name}` }));
  const rows = resultBlock('FR900', { topon: { appId: 'SYNTHETIC_TOPON', appKey:'SYNTHETIC_APP_KEY', units }, tradplus: { appId: 'SYNTHETIC_TP', units: [{ name: 'testopen2', id: 'SYNTHETIC_OPEN' }] } });
  assert.equal(rows[0][1], 'FR900');
  assert.equal(rows[2][1], '');
  assert.deepEqual(rows[4].slice(0,2),['TopOn App Key','SYNTHETIC_APP_KEY']);
  assert.deepEqual(rows[8], ['tradplus应用Id', 'SYNTHETIC_TP', 'testopen2', 'SYNTHETIC_OPEN']);
  assert.equal(DEFAULT_TRADPLUS[3].name, 'testopen2');
  assert.throws(() => resultBlock('FR900', { topon: { appId: 'x', appKey:'SYNTHETIC_APP_KEY', units: [{ name: 'a', id: '' }] } }), /UNIT_ID_REQUIRED/);
});
test('system placement presets preserve the confirmed names, order and platform types',()=>{
 assert.deepEqual(SYSTEM_UNIT_PRESETS.topon.map(item=>item.id),['topon_dual_inter','topon_basic_four','topon_test_and_live_eight']);
 assert.deepEqual(presetUnits('topon','topon_dual_inter'),[{name:'TEST_Inter',format:'interstitial'},{name:'Inter',format:'interstitial'}]);
 assert.deepEqual(presetUnits('topon','topon_basic_four'),[{name:'Native',format:'native'},{name:'Reward',format:'rewarded'},{name:'Splash',format:'app_open'},{name:'Inter',format:'interstitial'}]);
 assert.deepEqual(presetUnits('topon','topon_test_and_live_eight').map(unit=>unit.name),['TEST_Native','TEST_Inter','TEST_Splash','TEST_Reward','Native','Inter','Splash','Reward']);
 assert.deepEqual(presetUnits('tradplus','tradplus_six'),[
  {name:'bidint-old',format:'interstitial'},{name:'bidint-new',format:'interstitial'},{name:'testopen2',format:'app_open'},
  {name:'testopen1',format:'app_open'},{name:'testint2',format:'interstitial'},{name:'testint1',format:'interstitial'},
 ]);
});
test('plan hash binds group settings independent of key insertion order', () => {
  assert.equal(planHash({ b: 2, a: 1 }), planHash({ a: 1, b: 2 }));
  assert.notEqual(planHash({ group: 1 }), planHash({ group: 2 }));
});
test('probe only returns safe states, rejects wrong app and inactive bot', () => {
  assert.equal(assessIdentity({ app: { appId: 'SYNTHETIC_APP', secret: 'SYNTHETIC_SECRET' } }, 'SYNTHETIC_APP').status, 'SUCCESS');
  assert.equal(assessIdentity({ app_id: 'other' }, 'SYNTHETIC_APP').status, 'FAILED');
  assert.equal(assessBot({ ok: true, data: { bot: { activate_status: 2, open_id: 'ou_SYNTHETIC', name: 'SYNTHETIC_NAME' } } }).status, 'SUCCESS');
  assert.equal(assessBot({ code: 0, bot: { activate_status: 2, open_id: 'ou_SYNTHETIC' } }).status, 'SUCCESS');
  assert.equal(assessBot({ ok: true, data: { activate_status: 2, open_id: 'ou_SYNTHETIC' } }).status, 'SUCCESS');
  const state = assessBot({ ok: true, data: { bot: { activate_status: 1, open_id: 'ou_SYNTHETIC' } } });
  assert.deepEqual(Object.keys(state).sort(), ['error_code', 'status', 'step']);
  assert.equal(state.status, 'FAILED');
  assert.doesNotMatch(JSON.stringify(state), /SYNTHETIC/);
});
