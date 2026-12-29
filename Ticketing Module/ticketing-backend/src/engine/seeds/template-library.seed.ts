import { getTicketingSequelize } from '../init';
import { TemplateLibrary, TemplateLibraryDependency, TemplateLibraryItem } from '../models';

/**
 * Seeds global template_library master templates idempotently (including customer_onboarding_DT_customer_ing).
 */
export async function seedTemplateLibrary(actorId = 1): Promise<void> {
  const sequelize = getTicketingSequelize();
  await sequelize.transaction(async (transaction) => {
    const existing = await TemplateLibrary.findOne({
      where: { code: 'customer_onboarding_DT_customer_ing' },
      transaction
    });
    if (existing) {
      return;
    }

    const template = await TemplateLibrary.create(
      {
        code: 'customer_onboarding_DT_customer_ing',
        name: 'Customer Onboarding (Direct Tax - Identification)',
        isActive: true,
        createdBy: actorId
      },
      { transaction }
    );

    const root = await TemplateLibraryItem.create(
      {
        templateLibraryId: template.id,
        parentId: null,
        key: 'root',
        title: 'Customer Onboarding (DT Identification)',
        sequence: 0,
        requiresApproval: false,
        createdBy: actorId
      },
      { transaction }
    );

    const panItem = await TemplateLibraryItem.create(
      {
        templateLibraryId: template.id,
        parentId: root.id,
        key: 'pan_verification',
        title: 'Collect & Verify PAN Card',
        sequence: 1,
        requiresApproval: false,
        createdBy: actorId
      },
      { transaction }
    );

    const kycReview = await TemplateLibraryItem.create(
      {
        templateLibraryId: template.id,
        parentId: root.id,
        key: 'kyc_signoff',
        title: 'Manager KYC Sign-Off',
        sequence: 2,
        requiresApproval: true,
        approverRole: 'MANAGER',
        createdBy: actorId
      },
      { transaction }
    );

    await TemplateLibraryDependency.create(
      {
        itemId: kycReview.id,
        dependsOnId: panItem.id
      },
      { transaction }
    );
  });
}
