import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ModulesModule } from '../modules/modules.module';
import { IntegrationsModule } from '../integrations/integrations.module';
import { ModuleAccessGuard } from '../auth/module-access.guard';
import { FinanceiroOmieController } from './financeiro-omie.controller';
import { FinanceiroLancamentosController } from './financeiro-lancamentos.controller';
import { FinanceiroLancamentosService } from './financeiro-lancamentos.service';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';
import { FinanceCatalogController } from './finance-catalog.controller';
import { FinanceAccountsService } from './finance-accounts.service';
import { FinanceCategoriesService } from './finance-categories.service';
import { FinancePaymentMethodsService } from './finance-payment-methods.service';
import { SupplierPaymentDestinationsService } from './supplier-payment-destinations.service';
import { FinanceAccessService } from './finance-access.service';
import { FinanceCapabilityGuard } from './finance-capability.guard';
import { FinanceAuditService } from './finance-audit.service';
import { FinanceDelegationService } from './finance-delegation.service';
import { FinanceSettlementService } from './finance-settlement.service';
import { FinanceAllocationService } from './finance-allocation.service';
import { FinanceInstallmentService } from './finance-installment.service';
import { FinanceTransferService } from './finance-transfer.service';
import { FinanceDocumentService } from './finance-document.service';
import { FinanceReconciliationService } from './finance-reconciliation.service';
import { FinanceCardStatementService } from './finance-card-statement.service';
import { FinancePayrollDeductionService } from './finance-payroll-deduction.service';
import { FinancePhase2Controller } from './finance-phase2.controller';
import { FinanceOperationalController } from './finance-operational.controller';
import { FinanceCostCenterService } from './finance-cost-center.service';
import { FinanceRecurrenceService } from './finance-recurrence.service';
import { FinanceCardOperationsService } from './finance-card-operations.service';
import { FinanceWorkQueueService } from './finance-work-queue.service';
import { FinanceReportController } from './finance-report.controller';
import { FinanceReportService } from './finance-report.service';
import { FinanceManagementController } from './finance-management.controller';
import { FinanceManagementService } from './finance-management.service';
import { FinanceCompletionService } from './finance-completion.service';
import { FinanceImportController } from './import/finance-import.controller';
import { FinanceImportBatchService } from './import/finance-import-batch.service';
import { FinanceImportSimulationService } from './import/finance-import-simulation.service';
import { FinanceImportExecutionService } from './import/finance-import-execution.service';
import { FinanceImportReviewService } from './import/finance-import-review.service';
import { FinanceOmieSyncController } from './omie/finance-omie-sync.controller';
import { FinanceOmieConnectionService } from './omie/finance-omie-connection.service';
import { FinanceOmieSyncService } from './omie/finance-omie-sync.service';
import { FinanceOmieReconciliationService } from './omie/finance-omie-reconciliation.service';
import { FinanceOmieCatalogService } from './omie/finance-omie-catalog.service';
import { S3Module } from '../s3/s3.module';

@Module({
  imports: [AuthModule, ModulesModule, IntegrationsModule, S3Module],
  controllers: [
    FinanceiroOmieController,
    FinanceOmieSyncController,
    FinanceiroLancamentosController,
    FinanceCatalogController,
    FinancePhase2Controller,
    FinanceOperationalController,
    FinanceReportController,
    FinanceManagementController,
    FinanceImportController,
    CustomersController,
  ],
  providers: [
    ModuleAccessGuard,
    FinanceCapabilityGuard,
    FinanceiroLancamentosService,
    CustomersService,
    FinanceAccountsService,
    FinanceCategoriesService,
    FinancePaymentMethodsService,
    SupplierPaymentDestinationsService,
    FinanceAccessService,
    FinanceAuditService,
    FinanceDelegationService,
    FinanceSettlementService,
    FinanceAllocationService,
    FinanceInstallmentService,
    FinanceTransferService,
    FinanceDocumentService,
    FinanceReconciliationService,
    FinanceCardStatementService,
    FinanceCostCenterService,
    FinanceRecurrenceService,
    FinanceCardOperationsService,
    FinanceWorkQueueService,
    FinancePayrollDeductionService,
    FinanceReportService,
    FinanceManagementService,
    FinanceCompletionService,
    FinanceImportBatchService,
    FinanceImportSimulationService,
    FinanceImportExecutionService,
    FinanceImportReviewService,
    FinanceOmieConnectionService,
    FinanceOmieSyncService,
    FinanceOmieReconciliationService,
    FinanceOmieCatalogService,
  ],
  exports: [
    CustomersService,
    FinanceiroLancamentosService,
    FinanceAuditService,
    FinanceDelegationService,
    FinanceAccessService,
  ],
})
export class FinanceiroModule {}
