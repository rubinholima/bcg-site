import { computeExecutionPercent, formatContractDateNumeric } from "./player-contracts";

describe("datas e progresso de contrato", () => {
  it("exibe 14/10/2026 e 12/10/2029 sem voltar um dia", () => {
    expect(formatContractDateNumeric("2026-10-14")).toBe("14/10/2026");
    expect(formatContractDateNumeric("2029-10-12")).toBe("12/10/2029");
    expect(formatContractDateNumeric("2026-10-14T00:00:00.000Z")).toBe("14/10/2026");
    expect(formatContractDateNumeric("2029-10-12T00:00:00.000Z")).toBe("12/10/2029");
  });

  it("não inventa progresso de rascunho ou data ausente e limita entre 0 e 100", () => {
    expect(computeExecutionPercent("2026-10-14", "2029-10-12", "DRAFT")).toBeNull();
    expect(computeExecutionPercent(null, "2029-10-12", "ACTIVE")).toBeNull();
    expect(computeExecutionPercent("2099-01-01", "2099-12-31", "ACTIVE")).toBe(0);
    expect(computeExecutionPercent("2020-01-01", "2021-01-01", "ACTIVE")).toBe(100);
  });
});
