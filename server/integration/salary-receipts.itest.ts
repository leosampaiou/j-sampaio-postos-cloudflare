import { describe, expect, it } from "vitest";
import { createIntegrationHarness, integrationEnabled } from "./harness";

describe.skipIf(!integrationEnabled)("recibos salariais PostgreSQL", () => {
  it("protege CPF/endereço e mantém o snapshot mesmo após edição do funcionário", async () => {
    const harness = await createIntegrationHarness();
    const admin = await harness.bootstrapAdmin();
    const employeeId = await harness.createEmployee(
      admin,
      "Funcionário do Recibo"
    );
    const manager = await harness.as(admin);

    const safeEmployees = await manager.employees.list();
    const safeEmployee = safeEmployees.find(
      employee => employee.id === employeeId
    );
    expect(safeEmployee).toBeDefined();
    expect(safeEmployee).not.toHaveProperty("cpf");
    expect(safeEmployee).not.toHaveProperty("address");

    const managerEmployees = await manager.employees.manageList();
    const employee = managerEmployees.find(row => row.id === employeeId);
    expect(employee?.cpf).toMatch(/^\d{11}$/);
    expect(employee?.address).toContain("Vargem Grande");

    const receipt = await manager.salaryReceipts.create({
      employeeId,
      baseAmountCents: 350_025,
      commissionCents: 25_000,
      deductionsCents: 10_000,
      deductionsDescription: "Adiantamento salarial",
      paymentDate: "2026-12-30",
    });
    expect(receipt.amountCents).toBe(365_025);
    expect(receipt.baseAmountCents).toBe(350_025);
    expect(receipt.commissionCents).toBe(25_000);
    expect(receipt.deductionsCents).toBe(10_000);
    expect(receipt.deductionsDescription).toBe("Adiantamento salarial");
    expect(receipt.status).toBe("preparando");
    expect(receipt.employeeCpfSnapshot).toBe(employee?.cpf);
    expect(receipt.employeeAddressSnapshot).toBe(employee?.address);

    await manager.employees.updateProfile({
      id: employeeId,
      fullName: "Funcionário Atualizado",
      cpf: "52998224725",
      address: "Avenida Nova, 200, Centro, Vargem Grande/MA",
    });
    const history = await manager.salaryReceipts.list({ employeeId });
    expect(history).toHaveLength(1);
    expect(history[0].amountCents).toBe(365_025);
    expect(history[0].baseAmountCents).toBe(350_025);
    expect(history[0].commissionCents).toBe(25_000);
    expect(history[0].deductionsCents).toBe(10_000);
    expect(history[0].deductionsDescription).toBe("Adiantamento salarial");
    expect(history[0].employeeNameSnapshot).toBe("Funcionário do Recibo");
    expect(history[0].employeeCpfSnapshot).toBe(employee?.cpf);
    expect(history[0].employeeAddressSnapshot).toBe(employee?.address);

    const staff = await harness.createUser(admin, {
      username: "frentista.recibos",
      fullName: "Frentista Recibos",
      password: "Senha integração 123!",
      role: "frentista",
      employeeId,
    });
    const staffCaller = await harness.as(staff);
    await expect(
      staffCaller.salaryReceipts.list({ employeeId })
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(staffCaller.employees.manageList()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const staffEmployees = await staffCaller.employees.list();
    expect(staffEmployees).toHaveLength(1);
    expect(staffEmployees[0]).not.toHaveProperty("cpf");
    expect(staffEmployees[0]).not.toHaveProperty("address");
  });
});
