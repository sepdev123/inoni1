function amountCents(value) {
    const match = String(value ?? '').trim().match(/^(\d+)(?:\.(\d{1,2}))?$/);
    if (!match) return null;
    const cents = BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0') || '0');
    return cents <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(cents) : null;
}

function rateBasisPoints(value) {
    const match = String(value ?? '0').trim().match(/^(\d{1,3})(?:\.(\d{1,2}))?$/);
    if (!match) return null;
    const basisPoints = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0') || '0');
    return basisPoints <= 10000 ? basisPoints : null;
}

function percentageCents(baseCents, basisPoints) {
    return Number((BigInt(baseCents) * BigInt(basisPoints) + 5000n) / 10000n);
}

function calculatePayeCents(taxableIncomeCents) {
    const taxableIncome = BigInt(Math.max(0, taxableIncomeCents));
    const firstBracket = 6000000n;
    const secondBracket = 10000000n;
    const thirdBracket = 20000000n;
    const firstTaxable = taxableIncome > firstBracket ? (taxableIncome < secondBracket ? taxableIncome - firstBracket : 4000000n) : 0n;
    const secondTaxable = taxableIncome > secondBracket ? (taxableIncome < thirdBracket ? taxableIncome - secondBracket : 10000000n) : 0n;
    const thirdTaxable = taxableIncome > thirdBracket ? taxableIncome - thirdBracket : 0n;
    const weightedTax = firstTaxable * 1000n + secondTaxable * 2000n + thirdTaxable * 3000n;
    return Number((weightedTax + 5000n) / 10000n);
}

function calculatePayrollStatutory({
    salary,
    allowances,
    taxableAllowances = 0,
    taxRelief = 0,
    pensionableAllowances = 0,
    hazardAllowances = 0,
    maternityEnabled = false,
    maternityAllowances = 0,
    medicalEnabled = false,
    medicalAllowances = 0,
    medicalEmployeeRate = 0,
    medicalEmployerRate = 0,
    cbhiEnabled = false,
    cbhiAllowances = 0,
    cbhiEmployeeRate = 0,
    cbhiEmployerRate = 0,
}) {
    const fields = {
        salary, allowances, taxableAllowances, taxRelief, pensionableAllowances, hazardAllowances,
        maternityAllowances, medicalAllowances, cbhiAllowances,
    };
    const amounts = Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, amountCents(value)]));
    const rates = {
        medicalEmployeeRate: rateBasisPoints(medicalEmployeeRate),
        medicalEmployerRate: rateBasisPoints(medicalEmployerRate),
        cbhiEmployeeRate: rateBasisPoints(cbhiEmployeeRate),
        cbhiEmployerRate: rateBasisPoints(cbhiEmployerRate),
    };
    if (Object.values(amounts).some((value) => value === null) || Object.values(rates).some((value) => value === null)) {
        return null;
    }

    const salaryCents = amounts.salary;
    const allowanceCents = amounts.allowances;
    const allowanceBases = [
        amounts.taxableAllowances, amounts.pensionableAllowances, amounts.hazardAllowances,
        amounts.maternityAllowances, amounts.medicalAllowances, amounts.cbhiAllowances,
    ];
    if (allowanceBases.some((value) => value > allowanceCents)
        || amounts.taxRelief > salaryCents + amounts.taxableAllowances) return null;

    const taxableIncome = Math.max(0, salaryCents + amounts.taxableAllowances - amounts.taxRelief);
    const pensionableBase = salaryCents + amounts.pensionableAllowances;
    const hazardBase = salaryCents + amounts.hazardAllowances;
    const maternityBase = maternityEnabled ? salaryCents + amounts.maternityAllowances : 0;
    const medicalBase = medicalEnabled ? salaryCents + amounts.medicalAllowances : 0;
    const cbhiBase = cbhiEnabled ? salaryCents + amounts.cbhiAllowances : 0;
    const config = {
        version: 1,
        taxableAllowances: String(taxableAllowances),
        taxRelief: String(taxRelief),
        pensionableAllowances: String(pensionableAllowances),
        hazardAllowances: String(hazardAllowances),
        maternityEnabled: Boolean(maternityEnabled),
        maternityAllowances: String(maternityAllowances),
        medicalEnabled: Boolean(medicalEnabled),
        medicalAllowances: String(medicalAllowances),
        medicalEmployeeRate: String(medicalEmployeeRate),
        medicalEmployerRate: String(medicalEmployerRate),
        cbhiEnabled: Boolean(cbhiEnabled),
        cbhiAllowances: String(cbhiAllowances),
        cbhiEmployeeRate: String(cbhiEmployeeRate),
        cbhiEmployerRate: String(cbhiEmployerRate),
    };

    const employeePension = percentageCents(pensionableBase, 600);
    const employerPension = percentageCents(pensionableBase, 600);
    const employerOccupationalHazards = percentageCents(hazardBase, 200);
    const employeeMaternity = maternityEnabled ? percentageCents(maternityBase, 30) : 0;
    const employerMaternity = maternityEnabled ? percentageCents(maternityBase, 30) : 0;
    const employeeMedical = medicalEnabled ? percentageCents(medicalBase, rates.medicalEmployeeRate) : 0;
    const employerMedical = medicalEnabled ? percentageCents(medicalBase, rates.medicalEmployerRate) : 0;
    const employeeCbhi = cbhiEnabled ? percentageCents(cbhiBase, rates.cbhiEmployeeRate) : 0;
    const employerCbhi = cbhiEnabled ? percentageCents(cbhiBase, rates.cbhiEmployerRate) : 0;

    return {
        config,
        taxableIncome,
        paye: calculatePayeCents(taxableIncome),
        pensionableBase,
        employeePension,
        employerPension,
        hazardBase,
        employerOccupationalHazards,
        maternityBase,
        employeeMaternity,
        employerMaternity,
        medicalBase,
        employeeMedical,
        employerMedical,
        cbhiBase,
        employeeCbhi,
        employerCbhi,
    };
}

module.exports = { amountCents, rateBasisPoints, percentageCents, calculatePayeCents, calculatePayrollStatutory };
