import { Module } from '@nestjs/common';
import { S3Module } from '../s3/s3.module';
import { InventoryEntriesController } from './inventory-entries.controller';
import { InventoryEntriesService } from './inventory-entries.service';
import { AuthModule } from '../auth/auth.module';
import { ModulesModule } from '../modules/modules.module';
import { HelloSignModule } from '../hello-sign/hello-sign.module';
import { SuppliersController } from './suppliers.controller';
import { SuppliersService } from './suppliers.service';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';
import { PurchaseRequisitionsController } from './purchase-requisitions.controller';
import { PurchaseRequisitionsService } from './purchase-requisitions.service';
import { PurchaseOrdersController } from './purchase-orders.controller';
import { PurchaseOrdersService } from './purchase-orders.service';
import { StockMovementsController } from './stock-movements.controller';
import { StockMovementsService } from './stock-movements.service';
import { PurchaseWorkflowController, MyRequisitionsController } from './purchase-workflow.controller';
import { PurchaseWorkflowService } from './purchase-workflow.service';
import { TiSupportController, TiPublicController } from './ti-support.controller';
import { TiSupportService } from './ti-support.service';
import { InventoryCategoriesController } from './inventory-categories.controller';
import { InventoryCategoriesService } from './inventory-categories.service';
import { ComprasReportsController } from './compras-reports.controller';
import { ComprasReportsService } from './compras-reports.service';
import { InventoryDepartmentsController } from './inventory-departments.controller';
import { InventoryDepartmentsService } from './inventory-departments.service';
import { ModuleAccessGuard } from '../auth/module-access.guard';
import { MailService } from '../common/mail.service';
import { WorkflowNotifyService } from './workflow-notify.service';
import { PurchaseQuoteInviteService } from './purchase-quote-invite.service';
import { ProcurementAuditService } from './procurement-audit.service';
import { SupplierCategoriesController } from './supplier-categories.controller';
import { SupplierCategoriesService } from './supplier-categories.service';
import { ProcurementAccessService } from './procurement-access.service';
import { ProcurementCapabilityGuard } from './procurement-capability.guard';
import { ProcurementPermissionsController } from './procurement-permissions.controller';

@Module({
  imports: [AuthModule, ModulesModule, HelloSignModule, S3Module],
  controllers: [
    InventoryEntriesController,
    SuppliersController,
    ProductsController,
    PurchaseRequisitionsController,
    PurchaseOrdersController,
    StockMovementsController,
    PurchaseWorkflowController,
    MyRequisitionsController,
    TiSupportController,
    TiPublicController,
    InventoryCategoriesController,
    ComprasReportsController,
    InventoryDepartmentsController,
    SupplierCategoriesController,
    ProcurementPermissionsController,
  ],
  providers: [
    InventoryEntriesService,
    ProcurementAccessService,
    ProcurementCapabilityGuard,
    ProcurementAuditService,
    SupplierCategoriesService,
    SuppliersService,
    ProductsService,
    InventoryCategoriesService,
    PurchaseRequisitionsService,
    PurchaseOrdersService,
    StockMovementsService,
    PurchaseWorkflowService,
    TiSupportService,
    ComprasReportsService,
    InventoryDepartmentsService,
    ModuleAccessGuard,
    MailService,
    WorkflowNotifyService,
    PurchaseQuoteInviteService,
  ],
  exports: [
    SuppliersService,
    ProductsService,
    PurchaseRequisitionsService,
    PurchaseOrdersService,
    StockMovementsService,
    PurchaseWorkflowService,
    PurchaseQuoteInviteService,
    TiSupportService,
  ],
})
export class ComprasModule {}
