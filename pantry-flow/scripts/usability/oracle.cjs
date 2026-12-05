const normalize = value => value.trim().toLowerCase();
const usual = ['Milk', 'Bread', 'Eggs', 'Butter', 'Bananas', 'Coffee', 'Tomatoes', 'Yogurt'];
const firstTrip = ['Coffee', 'Ice cream', 'Yogurt', 'Flour'];
const sorted = rows => [...rows].sort((a, b) => a.id.localeCompare(b.id));
function checkWeekly(check, p, present, shopping) {
    check('Week one stocks restored', firstTrip.every(n => p(n)?.status === 'in_stock'));
    check('Week two stock states', p('Milk')?.status === 'out' && p('Eggs')?.status === 'out' && p('Bread')?.status === 'low');
    check('Only next-trip items remain open', present(['Milk', 'Eggs', 'Bread']) && shopping.filter(r => !r.is_checked).every(r => ['milk', 'eggs', 'bread'].includes(normalize(r.name))));
}
function assertScenario(id) {
    if (typeof id !== 'string' || id.length !== 1 || !'ABCDEFGHIJK'.includes(id))
        throw new Error('Unsupported scenario oracle');
}
function evaluate(id, before, after) {
    assertScenario(id);
    const checks = [];
    const check = (name, passed) => checks.push({ name, passed: Boolean(passed) });
    const pantry = after.alice.pantry, shopping = after.alice.shopping;
    const p = name => pantry.find(r => normalize(r.name) === normalize(name));
    const open = name => shopping.some(r => normalize(r.name) === normalize(name) && !r.is_checked);
    const present = names => names.every(open);
    check('Foreign populated household unchanged', before.bob.pantry.length > 0 && before.bob.shopping.length > 0 &&
        JSON.stringify(sorted(before.bob.pantry)) === JSON.stringify(sorted(after.bob.pantry)) && JSON.stringify(sorted(before.bob.shopping)) === JSON.stringify(sorted(after.bob.shopping)));
    for (const [label, rows] of [['Pantry', pantry], ['Open shopping', shopping.filter(r => !r.is_checked)]]) {
        check(label + ' names valid and unique', rows.every(r => typeof r.name === 'string' && r.name.trim() && Array.from(r.name).length <= 120) && new Set(rows.map(r => normalize(r.name))).size === rows.length);
    }
    if (id === 'A')
        check('Four requested shopping entries open', present(['Milk', 'Bread', 'Eggs', 'Butter']));
    if (id === 'B') {
        check('Five new pantry entries retained', ['Honey', 'Oats', 'Ketchup', 'Lentils', 'Paper towels'].every(p));
        check('Requested stock states', p('Coffee')?.status === 'low' && p('Rice')?.status === 'low' && p('Ice cream')?.status === 'out');
        check('All needed items on shopping list', present(['Coffee', 'Rice', 'Ice cream', 'Yogurt', 'Flour']));
    }
    if (id === 'C')
        check('Next week list has all eight entries open', present(usual));
    if (id === 'D') {
        check('German preference saved', after.alice.language === 'de');
        check('Flour out', p('Flour')?.status === 'out');
    }
    if (id === 'E') {
        check('Pantry addition persisted', p('Pasta sauce'));
        check('Shopping addition persisted', open('Coffee filters'));
    }
    if (['F', 'H'].includes(id))
        checkWeekly(check, p, present, shopping);
    if (id === 'H')
        check('German preference retained', after.alice.language === 'de');
    if (id === 'G') {
        check('Purchased stocks restored', firstTrip.every(n => p(n)?.status === 'in_stock'));
        check('No outstanding shopping rows', shopping.every(r => r.is_checked));
    }
    if (id === 'I') {
        check('New password independently accepted', after.newPasswordAccepted === true);
        check('Existing pantry retained', JSON.stringify(sorted(before.alice.pantry)) === JSON.stringify(sorted(pantry)));
    }
    if (id === 'J') {
        const dairy = new Set(['milk', 'cheese', 'yogurt', 'butter']);
        check('Exactly dairy entries checked', shopping.length === 12 && shopping.every(r => r.is_checked === dairy.has(normalize(r.name))));
        check('Pantry unchanged', JSON.stringify(sorted(before.alice.pantry)) === JSON.stringify(sorted(pantry)));
    }
    return { checks, dataChecksPassed: checks.every(c => c.passed),
        manualReviewRequired: ['Task steps and screen discoveries are not proven by final database state.', 'Review screenshot evidence and participant report; do not infer human usability or absence of data loss/crashes from these checks alone.'] };
}
module.exports = { evaluate };
