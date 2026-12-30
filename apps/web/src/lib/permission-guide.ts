export interface ResourceGuideMeta {
  titleEn: string;
  titleAr: string;
  summaryEn: string;
  summaryAr: string;
}

export interface PermissionGuideMeta {
  titleEn: string;
  titleAr: string;
  effectEn: string;
  effectAr: string;
}

export interface RoleGuideMeta {
  slug: string;
  nameEn: string;
  nameAr: string;
  purposeEn: string;
  purposeAr: string;
}

export const RESOURCE_GUIDE: Record<string, ResourceGuideMeta> = {
  business: {
    titleEn: 'Business Identity & Setup',
    titleAr: 'هوية الشركة وإعداد النشاط',
    summaryEn: 'Controls company name, logo, contacts, tax, working hours, and legal policies.',
    summaryAr: 'يتحكم باسم الشركة، الشعار، بيانات التواصل، الضرائب، ساعات العمل والسياسات.',
  },
  branches: {
    titleEn: 'Branches Management',
    titleAr: 'إدارة الفروع',
    summaryEn: 'Create/edit store branches, coordinates, pickup/delivery flags.',
    summaryAr: 'إنشاء وتعديل الفروع وإحداثياتها وتفعيل الاستلام والتوصيل.',
  },
  themes: {
    titleEn: 'Theme Studio & Design',
    titleAr: 'استوديو القوالب والتصميم',
    summaryEn: 'Edit storefront colors, fonts, layouts, preview drafts, and publish.',
    summaryAr: 'تعديل ألوان المتجر، الخطوط، التخطيط، المعاينة والنشر.',
  },
  banners: {
    titleEn: 'Promotional Banners',
    titleAr: 'البانرات الترويجية',
    summaryEn: 'Manage hero, mid-page, and promo-strip banners.',
    summaryAr: 'إدارة بانرات الصفحة الرئيسية والحملات الترويجية.',
  },
  catalog: {
    titleEn: 'Catalog (Categories & Products)',
    titleAr: 'الكتالوج (الأقسام والمنتجات)',
    summaryEn: 'Manage categories, products, variants, SKUs, prices, and images.',
    summaryAr: 'إدارة الأقسام، المنتجات، الخيارات، الأسعار والصور.',
  },
  inventory: {
    titleEn: 'Branch Inventory & Stock',
    titleAr: 'مخزون الفروع',
    summaryEn: 'View and adjust stock quantities per branch.',
    summaryAr: 'عرض وتعديل كميات المخزون في كل فرع.',
  },
  delivery: {
    titleEn: 'Delivery Zones & Pricing Rules',
    titleAr: 'نطاقات وتسعير التوصيل',
    summaryEn: 'Configure delivery zones, geofencing, and pricing formulas.',
    summaryAr: 'إعداد مناطق التوصيل وحدود التغطية وقواعد التسعير.',
  },
  orders: {
    titleEn: 'Orders & Fulfillment',
    titleAr: 'الطلبات والتجهيز',
    summaryEn: 'View orders, confirm, prepare, cancel, and transition order states.',
    summaryAr: 'عرض الطلبات، تأكيدها، تجهيزها، وتحديث حالاتها.',
  },
  couriers: {
    titleEn: 'Couriers Management',
    titleAr: 'إدارة المناديب',
    summaryEn: 'View couriers, create courier accounts, and assign orders.',
    summaryAr: 'عرض المناديب، إنشاء حساباتهم، وإسناد الطلبات لهم.',
  },
  courier: {
    titleEn: 'Courier Mobile App (PWA)',
    titleAr: 'تطبيق المندوب (PWA)',
    summaryEn: 'Dedicated mobile interface for couriers to accept/deliver assigned orders.',
    summaryAr: 'واجهة المندوب المخصصة لقبول وتوصيل الطلبات المسندة إليه.',
  },
  payments: {
    titleEn: 'Payments, Wallets & Refunds',
    titleAr: 'المدفوعات والمحافظ والاسترداد',
    summaryEn: 'Verify manual transfers/receipts, reconcile COD, issue refunds, configure gateways.',
    summaryAr: 'مراجعة الحوالات والإيصالات، تسوية الدفع عند الاستلام، الاسترداد وإعداد البوابات.',
  },
  returns: {
    titleEn: 'Returns & Exchanges',
    titleAr: 'المرتجعات والاستبدال',
    summaryEn: 'Review customer return requests and approve/reject refunds.',
    summaryAr: 'مراجعة طلبات الإرجاع والموافقة عليها أو رفضها.',
  },
  promotions: {
    titleEn: 'Coupons, Flash Sales & Loyalty',
    titleAr: 'الكوبونات والعروض والولاء',
    summaryEn: 'Create discount coupons, flash sales, and loyalty rules.',
    summaryAr: 'إنشاء كوبونات الخصم والعروض السريعة وإعدادات نقاط الولاء.',
  },
  reports: {
    titleEn: 'Analytics & Financial Exports',
    titleAr: 'التحليلات وتصدير التقارير',
    summaryEn: 'View KPIs, net revenue, and export Excel/PDF/CSV reports.',
    summaryAr: 'عرض مؤشرات الأداء وصافي الإيرادات وتصدير Excel و PDF و CSV.',
  },
  messages: {
    titleEn: 'Order Messaging',
    titleAr: 'محادثات الطلبات',
    summaryEn: 'Read and reply to customer/courier messages linked to orders.',
    summaryAr: 'قراءة والرد على محادثات العملاء والمناديب المرتبطة بالطلبات.',
  },
  notifications: {
    titleEn: 'Notifications Engine',
    titleAr: 'إدارة الإشعارات',
    summaryEn: 'View and manage multi-channel notification jobs and templates.',
    summaryAr: 'عرض وإدارة طوابير الإشعارات والقوالب.',
  },
  users: {
    titleEn: 'User Accounts Governance',
    titleAr: 'حوكمة حسابات المستخدمين',
    summaryEn: 'List, create, update, and suspend/reactivate user accounts.',
    summaryAr: 'عرض وإنشاء وتعديل وتعليق أو تفعيل حسابات المستخدمين.',
  },
  roles: {
    titleEn: 'Custom Roles',
    titleAr: 'الأدوار الوظيفية',
    summaryEn: 'View, create, edit, and delete custom roles.',
    summaryAr: 'عرض وإنشاء وتعديل وحذف الأدوار المخصصة.',
  },
  permissions: {
    titleEn: 'Permissions Assignment',
    titleAr: 'إسناد الصلاحيات',
    summaryEn: 'List permissions and assign roles/permissions to users.',
    summaryAr: 'عرض الصلاحيات وإسناد الأدوار للمستخدمين.',
  },
  rbac: {
    titleEn: 'Full RBAC Governance',
    titleAr: 'إدارة منظومة الصلاحيات الكاملة',
    summaryEn: 'Master permission for the Super Admin Permission Builder.',
    summaryAr: 'صلاحية شاملة لمنشئ الصلاحيات في الإدارة العليا.',
  },
  sessions: {
    titleEn: 'Live Sessions Control',
    titleAr: 'إدارة الجلسات النشطة',
    summaryEn: 'Inspect active user sessions/devices and revoke them immediately.',
    summaryAr: 'مراقبة الجلسات والأجهزة النشطة وإلغاؤها فوراً من الخادم.',
  },
  audit: {
    titleEn: 'Immutable Audit Log',
    titleAr: 'سجل التدقيق غير القابل للتعديل',
    summaryEn: 'View hash-chained security and operational audit trails.',
    summaryAr: 'الاطلاع على سجل التدقيق الأمني والتشغيلي المتسلسل.',
  },
  impersonation: {
    titleEn: 'Audited Impersonation',
    titleAr: 'الانتحال الإداري الموثق',
    summaryEn: 'Temporarily act on behalf of another user with logged reason & expiry.',
    summaryAr: 'الدخول بالنيابة عن مستخدم آخر مؤقتاً مع تسجيل السبب.',
  },
  files: {
    titleEn: 'Protected File Access & Uploads',
    titleAr: 'رفع الملفات والوصول للمرفقات',
    summaryEn: 'Upload media/receipts and view private order/payment attachments.',
    summaryAr: 'رفع الصور والمرفقات والوصول لإيصالات الدفع وإثباتات التسليم.',
  },
  account: {
    titleEn: 'Personal Account',
    titleAr: 'الحساب الشخصي',
    summaryEn: 'Manage own profile, password, MFA, and saved addresses.',
    summaryAr: 'إدارة الملف الشخصي، كلمة المرور، التحقق الثنائي، والعناوين.',
  },
};

export const PERMISSION_GUIDE: Record<string, PermissionGuideMeta> = {
  'business:read': { titleEn: 'View Business Setup', titleAr: 'عرض إعداد النشاط', effectEn: 'Shows the Business Setup tab in /admin.', effectAr: 'يُظهر تبويب إعداد النشاط والشركة في لوحة المتجر.' },
  'business:write': { titleEn: 'Edit Business Identity & Logo', titleAr: 'تعديل هوية الشركة والشعار', effectEn: 'Allows saving company info, policies, and uploading the logo.', effectAr: 'يسمح بتعديل بيانات الشركة والسياسات ورفع الشعار.' },
  'branches:read': { titleEn: 'View Branches', titleAr: 'عرض الفروع', effectEn: 'Shows the Branches tab in /admin.', effectAr: 'يُظهر تبويب الفروع في لوحة المتجر.' },
  'branches:write': { titleEn: 'Manage Branches', titleAr: 'إدارة الفروع', effectEn: 'Create, edit, or deactivate store branches.', effectAr: 'إنشاء وتعديل وتعطيل فروع المتجر.' },
  'themes:read': { titleEn: 'View Theme Studio', titleAr: 'عرض استوديو القوالب', effectEn: 'Shows the Theme Studio tab in /admin.', effectAr: 'يُظهر تبويب استوديو القوالب في لوحة المتجر.' },
  'themes:write': { titleEn: 'Edit Theme Drafts', titleAr: 'تعديل مسودات القوالب', effectEn: 'Edit colors, fonts, layouts, and preview drafts.', effectAr: 'تعديل الألوان والخطوط والتخطيط ومعاينة المسودات.' },
  'themes:publish': { titleEn: 'Publish & Rollback Themes', titleAr: 'نشر القوالب والتراجع', effectEn: 'Publish theme drafts live or roll back versions.', effectAr: 'نشر القالب للجمهور أو التراجع لإصدار سابق.' },
  'banners:read': { titleEn: 'View Banners', titleAr: 'عرض البانرات', effectEn: 'Shows banner management inside Theme Studio.', effectAr: 'يُظهر إدارة البانرات داخل استوديو القوالب.' },
  'banners:write': { titleEn: 'Manage Banners', titleAr: 'إدارة البانرات', effectEn: 'Create, edit, and delete storefront banners.', effectAr: 'إنشاء وتعديل وحذف البانرات الترويجية.' },
  'catalog:read': { titleEn: 'View Catalog', titleAr: 'عرض الكتالوج', effectEn: 'Shows the Catalog & Inventory tab and product list.', effectAr: 'يُظهر تبويب الكتالوج وقائمة المنتجات والأقسام.' },
  'catalog:write': { titleEn: 'Manage Products & Images', titleAr: 'إدارة المنتجات والصور والأقسام', effectEn: 'Create/edit categories, products, variants, and upload product images.', effectAr: 'إنشاء وتعديل الأقسام والمنتجات والخيارات ورفع صورها.' },
  'inventory:read': { titleEn: 'View Branch Stock', titleAr: 'عرض مخزون الفروع', effectEn: 'Shows the Branch Inventory table in Catalog & Inventory.', effectAr: 'يُظهر جدول مخزون الفروع في لوحة الكتالوج والمخزون.' },
  'inventory:adjust': { titleEn: 'Adjust Stock Quantities', titleAr: 'تعديل كميات المخزون', effectEn: 'Enables updating stock quantities per branch.', effectAr: 'يفعّل تعديل وحفظ كميات المخزون لكل فرع.' },
  'delivery:read': { titleEn: 'View Delivery Rules', titleAr: 'عرض قواعد التوصيل', effectEn: 'Shows the Delivery Rules tab in /admin.', effectAr: 'يُظهر تبويب نطاقات وتسعير التوصيل.' },
  'delivery:write': { titleEn: 'Manage Delivery Rules', titleAr: 'إدارة قواعد التوصيل', effectEn: 'Create/update delivery zones, geofencing, and pricing.', effectAr: 'إنشاء وتعديل مناطق التوصيل وقواعد التسعير.' },
  'orders:read': { titleEn: 'View Orders', titleAr: 'عرض الطلبات', effectEn: 'Shows the Orders & Couriers tab (scoped to branch if branch-scoped).', effectAr: 'يُظهر تبويب الطلبات (ومقيد بالفرع إذا كان الدور مقيداً بفرع).' },
  'orders:manage': { titleEn: 'Process & Transition Orders', titleAr: 'إدارة وتحديث حالات الطلبات', effectEn: 'Confirm, prepare, dispatch, or cancel orders.', effectAr: 'تأكيد الطلبات وتجهيزها وتحديث مراحلها أو إلغائها.' },
  'couriers:read': { titleEn: 'View Couriers', titleAr: 'عرض المناديب', effectEn: 'View courier list and active assignments.', effectAr: 'عرض قائمة المناديب ومهامهم.' },
  'couriers:write': { titleEn: 'Create & Edit Couriers', titleAr: 'إنشاء وتعديل المناديب', effectEn: 'Create courier accounts and update courier profiles.', effectAr: 'إنشاء حسابات المناديب وتعديل بياناتهم.' },
  'couriers:assign': { titleEn: 'Assign Couriers', titleAr: 'إسناد الطلبات للمناديب', effectEn: 'Assign or reassign orders to couriers.', effectAr: 'إسناد الطلبات أو إعادة إسنادها للمناديب.' },
  'courier:self': { titleEn: 'Use Courier PWA', titleAr: 'استخدام تطبيق المندوب', effectEn: 'Grants access to /courier mobile delivery app.', effectAr: 'يسمح بفتح واجهة المندوب /courier وتنفيذ التوصيل.' },
  'payments:read': { titleEn: 'View Payments Queue', titleAr: 'عرض قائمة المدفوعات', effectEn: 'Shows the Payments Queue tab in /admin.', effectAr: 'يُظهر تبويب مراجعة المدفوعات في لوحة المتجر.' },
  'payments:verify': { titleEn: 'Approve / Decline Transfers', titleAr: 'اعتماد ورفض الحوالات', effectEn: 'Verify manual transfer receipts and COD settlements.', effectAr: 'اعتماد أو رفض إيصالات الحوالات وتأكيد تحصيل الدفع.' },
  'payments:refund': { titleEn: 'Issue Refunds', titleAr: 'إصدار الاسترداد المالي', effectEn: 'Execute partial or full refunds.', effectAr: 'إصدار استرداد مالي جزئي أو كلي.' },
  'payments:configure': { titleEn: 'Configure Payment Methods', titleAr: 'إعداد وسائل الدفع والمحافظ', effectEn: 'Enable/disable payment methods and wallet account details.', effectAr: 'تفعيل/تعطيل طرق الدفع وتعديل أرقام المحافظ والحسابات.' },
  'returns:read': { titleEn: 'View Returns', titleAr: 'عرض المرتجعات', effectEn: 'View customer return requests.', effectAr: 'عرض طلبات الإرجاع والاستبدال.' },
  'returns:manage': { titleEn: 'Manage Return Intake', titleAr: 'إدارة استلام المرتجعات', effectEn: 'Update return status and record item receipt.', effectAr: 'تحديث حالة المرتجع وتسجيل استلامه.' },
  'returns:approve': { titleEn: 'Approve / Reject Returns', titleAr: 'اعتماد المرتجعات', effectEn: 'Approve returns and trigger restock & refund.', effectAr: 'اعتماد المرتجع وإعادة المخزون وتشغيل الاسترداد.' },
  'promotions:read': { titleEn: 'View Promos & Loyalty', titleAr: 'عرض العروض والولاء', effectEn: 'Shows the Promos & Loyalty tab in /admin.', effectAr: 'يُظهر تبويب العروض والولاء في لوحة المتجر.' },
  'promotions:write': { titleEn: 'Manage Promos & Coupons', titleAr: 'إدارة الكوبونات والعروض', effectEn: 'Create/edit coupons, flash sales, and loyalty settings.', effectAr: 'إنشاء وتعديل الكوبونات والعروض السريعة وإعدادات الولاء.' },
  'reports:read': { titleEn: 'View Analytics', titleAr: 'عرض التحليلات', effectEn: 'Shows the Analytics & Exports tab in /admin.', effectAr: 'يُظهر تبويب التحليلات والمبيعات في لوحة المتجر.' },
  'reports:export': { titleEn: 'Export Reports', titleAr: 'تصدير التقارير', effectEn: 'Download Excel (XLSX), PDF, and CSV reports.', effectAr: 'تنزيل تقارير Excel و PDF و CSV.' },
  'messages:read': { titleEn: 'Read Order Messages', titleAr: 'قراءة محادثات الطلبات', effectEn: 'View customer and courier messages on orders.', effectAr: 'قراءة رسائل العملاء والمناديب المرتبطة بالطلبات.' },
  'messages:write': { titleEn: 'Send Order Messages', titleAr: 'إرسال رسائل الطلبات', effectEn: 'Reply to order conversations.', effectAr: 'الرد على محادثات الطلبات.' },
  'notifications:read': { titleEn: 'View Notifications', titleAr: 'عرض الإشعارات', effectEn: 'View notification inbox and delivery status.', effectAr: 'عرض الإشعارات الواردة وحالة التسليم.' },
  'notifications:manage': { titleEn: 'Manage Notification Jobs', titleAr: 'إدارة قوالب ومهام الإشعارات', effectEn: 'Configure notification channels and retry failed jobs.', effectAr: 'إدارة قنوات الإشعارات وإعادة محاولة الإرسال.' },
  'users:read': { titleEn: 'View Users', titleAr: 'عرض المستخدمين', effectEn: 'Shows the Users tab in /super-admin.', effectAr: 'يُظهر تبويب المستخدمين في الإدارة العليا.' },
  'users:write': { titleEn: 'Create & Edit Users', titleAr: 'إنشاء وتعديل المستخدمين', effectEn: 'Create staff accounts and update user details.', effectAr: 'إنشاء حسابات الموظفين وتعديل بياناتهم.' },
  'users:suspend': { titleEn: 'Suspend / Activate Users', titleAr: 'تعليق وتفعيل الحسابات', effectEn: 'Suspend users and immediately revoke their sessions.', effectAr: 'إيقاف/تفعيل الحسابات وإنهاء جلساتها فوراً.' },
  'roles:read': { titleEn: 'View Roles', titleAr: 'عرض الأدوار', effectEn: 'Shows the Roles & Permission Builder tab in /super-admin.', effectAr: 'يُظهر تبويب منشئ الصلاحيات والأدوار.' },
  'roles:write': { titleEn: 'Create & Edit Roles', titleAr: 'إنشاء وتعديل الأدوار', effectEn: 'Create, edit, and delete custom roles.', effectAr: 'إنشاء وتعديل وحذف الأدوار المخصصة.' },
  'permissions:read': { titleEn: 'View Permissions List', titleAr: 'عرض قائمة الصلاحيات', effectEn: 'List available permissions in Permission Builder.', effectAr: 'عرض قائمة الصلاحيات المتاحة في المنشئ.' },
  'permissions:assign': { titleEn: 'Assign Roles & Permissions', titleAr: 'إسناد الأدوار والصلاحيات', effectEn: 'Assign roles to users and update role permissions.', effectAr: 'إسناد الأدوار للمستخدمين وتعديل صلاحيات كل دور.' },
  'rbac:manage': { titleEn: 'Full RBAC Control', titleAr: 'التحكم الكامل بالصلاحيات', effectEn: 'Full access to Permission Builder & Role Governance.', effectAr: 'تحكم كامل بمنشئ الصلاحيات وحوكمة الأدوار.' },
  'sessions:read': { titleEn: 'View Active Sessions', titleAr: 'عرض الجلسات النشطة', effectEn: 'Shows the Live Sessions tab in /super-admin.', effectAr: 'يُظهر تبويب إدارة الجلسات النشطة في الإدارة العليا.' },
  'sessions:revoke': { titleEn: 'Revoke Sessions', titleAr: 'إنهاء الجلسات النشطة', effectEn: 'Terminate user sessions immediately on the server.', effectAr: 'إغلاق أي جلسة مستخدم فوراً من الخادم.' },
  'audit:read': { titleEn: 'View Audit Log', titleAr: 'عرض سجل التدقيق', effectEn: 'Shows the Immutable Audit Log tab in /super-admin.', effectAr: 'يُظهر تبويب سجل التدقيق غير القابل للتعديل.' },
  'impersonation:start': { titleEn: 'Impersonate Users', titleAr: 'الانتحال الإداري الموثق', effectEn: 'Act on behalf of another user with reason & audit trail.', effectAr: 'الدخول بالنيابة عن مستخدم آخر مع تسجيل السبب في التدقيق.' },
  'files:read_all': { titleEn: 'View Protected Files', titleAr: 'عرض المرفقات المحمية', effectEn: 'View private payment receipts and proof-of-delivery photos.', effectAr: 'عرض إيصالات الدفع وصور إثبات التسليم المحمية.' },
  'files:upload': { titleEn: 'Upload Files', titleAr: 'رفع الملفات', effectEn: 'Upload images, receipts, or proof-of-delivery attachments.', effectAr: 'رفع الصور وإيصالات التحويل ومرفقات التسليم.' },
  'account:self': { titleEn: 'Manage Own Account', titleAr: 'إدارة الحساب الشخصي', effectEn: 'Access /account for profile, addresses, orders, and MFA.', effectAr: 'الوصول لصفحة /account لإدارة الملف الشخصي والعناوين والمصادقة.' },
};

export const ROLE_GUIDE: RoleGuideMeta[] = [
  { slug: 'super_admin', nameEn: 'Super Administrator', nameAr: 'مدير النظام الأعلى', purposeEn: 'Full platform governance: RBAC, users, live sessions, audit log, impersonation, and store ops (MFA required).', purposeAr: 'أعلى سلطة بالمنصة: الصلاحيات، المستخدمين، الجلسات، سجل التدقيق، الانتحال، وإدارة المتجر (يتطلب MFA).' },
  { slug: 'store_owner', nameEn: 'Store Owner', nameAr: 'مالك المتجر', purposeEn: 'Full commercial management: business identity/logo, branches, themes, catalog, promos, payments, analytics (MFA required).', purposeAr: 'الإدارة التجارية الكاملة: الهوية والشعار، الفروع، القوالب، المنتجات، العروض، المدفوعات والتحليلات (يتطلب MFA).' },
  { slug: 'branch_manager', nameEn: 'Branch Manager', nameAr: 'مدير الفرع', purposeEn: 'Branch-scoped: manages inventory, orders, and courier assignments ONLY for their assigned branch.', purposeAr: 'مقيد بفرعه فقط: يدير مخزون وطلبات ومناديب الفرع المعيّن له فقط.' },
  { slug: 'finance_verifier', nameEn: 'Finance Verifier', nameAr: 'المدقق المالي', purposeEn: 'Verifies manual transfer receipts, COD settlements, approves refunds, and exports financial reports (MFA required).', purposeAr: 'مراجعة واعتماد إيصالات الحوالات، تسويات الدفع عند الاستلام، المرتجعات والتقارير المالية (يتطلب MFA).' },
  { slug: 'catalog_manager', nameEn: 'Catalog Manager', nameAr: 'مدير الكتالوج', purposeEn: 'Manages categories, products, variants, product images, and promotional banners.', purposeAr: 'إدارة الأقسام، المنتجات، الخيارات، صور المنتجات والبانرات الترويجية.' },
  { slug: 'support_agent', nameEn: 'Support Agent', nameAr: 'موظف خدمة العملاء', purposeEn: 'Handles order-linked customer conversations and return intake without modifying prices or finances.', purposeAr: 'الرد على محادثات العملاء ومتابعة طلبات الإرجاع دون تعديل الأسعار أو المدفوعات.' },
  { slug: 'courier', nameEn: 'Courier', nameAr: 'مندوب التوصيل', purposeEn: 'Uses /courier PWA to accept/reject assigned orders, update delivery status, and record COD/POD.', purposeAr: 'يستخدم تطبيق المندوب /courier لقبول/رفض الطلبات وتحديث التوصيل وتحصيل النقد.' },
  { slug: 'customer', nameEn: 'Customer', nameAr: 'العميل', purposeEn: 'Storefront shopping, saved addresses, order history, returns, and messaging.', purposeAr: 'التسوق، العناوين المحفوظة، سجل الطلبات، المرتجعات والمحادثات.' },
];
