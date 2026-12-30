# Store Owner & Super Admin Guide (English / العربية)

---

## Part I — English Guide

### 1. Accessing the Consoles & MFA Requirement
- **Store Owner / Staff Console**: `/admin` (or `/ar/admin`, `/en/admin`)
- **Platform Super Admin Console**: `/super-admin` (or `/ar/super-admin`, `/en/super-admin`)
- **Mandatory MFA**: Accounts with `super_admin`, `store_owner`, or `finance_verifier` roles must complete TOTP MFA verification (`/account` or login flow) before accessing any console endpoints. Save your 8 single-use recovery codes securely upon enrollment.

### 2. Store Owner Console (`/admin`)
Tabs visible in `/admin` adapt dynamically to your assigned permissions:
1. **Analytics & Exports (`reports:read`, `reports:export`)**:
   - Filter KPIs by branch and date range (`from` / `to`).
   - **Net Revenue Formula**: `grossPaidMinor - refundedMinor`, strictly counting settled `paid` charges/COD collections on non-cancelled, non-returned orders and subtracting `paid` refunds. Declined, expired, and cancelled transactions never inflate revenue.
   - Export reports directly in **Excel (`.xlsx`)**, **UTF-8 BOM CSV (`.csv`)**, or **Arabic/English PDF (`.pdf`)**.
2. **Business Setup (`business:read`, `business:write`)**:
   - Configure bilingual store name, tagline, default currency (`USD`, `YER`, `SAR`, etc.), tax rate (basis points, e.g. `500` = `5.00%`), support email/phone/WhatsApp, address, working hours JSON, bilingual policies (terms, privacy, returns), and loyalty program toggles (`loyaltyEnabled`, `loyaltyEarnRateBps`, `loyaltyRedeemMinorPerPoint`).
3. **Branches (`branches:read`, `branches:write`)**:
   - Create and manage multi-branch locations with code, bilingual names, governorate/district, coordinates, working hours, `pickupEnabled`, `deliveryEnabled`, and `isActive`.
4. **Theme Studio (`themes:read`, `themes:write`, `themes:publish`, `banners:*`)**:
   - Choose template (`modern`, `classic`, `minimal`, `editorial`) and color mode (`light`, `dark`, `system`).
   - Customize light/dark color palettes, English & Arabic fonts, button styles (`rounded`, `pill`, `sharp`), card styles (`elevated`, `bordered`, `flat`), header/footer/product/checkout layouts, and drag/reorder homepage sections (`sectionOrder`).
   - **Draft / Preview / Publish / Rollback**: Edits save strictly to `draft_*` without altering the live storefront. Generate a signed preview link (`POST /admin/themes/:id/preview-token`), verify live appearance, click **Publish** (`POST /admin/themes/:id/publish`) to create an immutable `theme_versions` snapshot, or **Rollback** to any prior version ID.
   - Manage promotional banners (`hero`, `mid`, `promo_strip`) with scheduling windows.
5. **Catalog & Inventory (`catalog:read/write`, `inventory:read/adjust`)**:
   - Manage nested categories, products (`draft`/`active`/`archived`), and variants (independent SKU, barcode, price, weight).
   - Adjust per-branch `stockQty` and `lowStockThreshold` (branch managers are scoped strictly to their assigned branch).
6. **Orders & Couriers (`orders:read/manage`, `couriers:*`, `returns:*`)**:
   - Filter orders by branch/status/search, advance order lifecycle states (`confirmed` -> `preparing` -> `ready_for_dispatch` -> `out_for_delivery` -> `delivered` -> `completed`), print Arabic/English PDF Invoices and Packing Slips, assign couriers (manual or auto-select least-loaded available branch courier), manage courier profiles, and approve/reject customer return requests (with optional inventory restock and refund execution).
7. **Payments Queue (`payments:read/verify/refund`)**:
   - Inspect `under_verification` manual transfers (`Jaib`, `Jawali`, `Floosak`, `Kuraimi`, `OneCash`, `Bank Transfer`), view the uploaded receipt image/PDF via protected `/api/v1/files/:id`, cross-check the customer's `transactionReference` (optionally enforce `expectedReference` match), and click **Approve** or **Decline** (with reason).
   - Issue partial or full refunds (`POST /admin/payments/:txId/refund`) up to the settled paid amount.
   - Configure active payment methods, account numbers, account holder names, and instructions.
8. **Delivery Rules (`delivery:read/write`)**:
   - Configure `delivery_zones` (governorate/district/area + optional GeoJSON polygon or center latitude/longitude + radius km geofence) and `delivery_rules` (`flat`, `distance_per_km`, `weight_tiered`, `free_threshold`, `urgent_surcharge_minor`, `priority`).
9. **Promos & Loyalty (`promotions:read/write`)**:
   - Create coupons (`percent`, `fixed`, `free_shipping`), automatic promotions (`category_discount`, `cart_threshold`, `bogo`), time-bounded flash sales with stock caps, loyalty rules, and manual customer loyalty point adjustments.

### 3. Super Admin Governance Console (`/super-admin`)
1. **Permission Builder & Roles**: Create custom roles (`slug`, bilingual names, `isBranchScoped`) and assign any subset of the 51 permissions. Changes apply immediately on the API. System roles cannot be deleted.
2. **Users, Suspension & Impersonation**: Create staff accounts, assign global or branch-scoped roles (`{ role_id, branch_id }`), suspend/reactivate accounts (suspending immediately revokes all user sessions), and start **time-bounded audited impersonation** with a mandatory reason.
   - *Safety Guards*: Nested impersonation and impersonating another `super_admin` are strictly blocked (`403`). A persistent banner tracks active impersonation with 1-click stop.
3. **Live Sessions Dashboard**: Inspect all active/revoked sessions (user, IP, device label, user-agent, MFA state, impersonation metadata, last seen) and revoke any session immediately server-side.
4. **Immutable Audit Log**: Search and filter every security and operational mutation (`actorUserId`, `effectiveUserId`, `beforeJson`, `afterJson`), and run **Verify Chain Integrity** (`GET /api/v1/super-admin/audit-logs/verify`) to confirm zero tampering across the SHA-256 hash chain.

---

## القسم الثاني — الدليل العربي لإدارة المتجر والإدارة العليا

### 1. الوصول إلى لوحات التحكم والمصادقة الثنائية (MFA)
- **لوحة مالك المتجر والموظفين**: `/ar/admin`
- **لوحة مدير النظام الأعلى**: `/ar/super-admin`
- **المصادقة الثنائية الإلزامية**: يجب على حسابات `super_admin` و `store_owner` و `finance_verifier` إتمام التحقق الثنائي (TOTP) قبل تنفيذ أي عمليات إدارية، مع حفظ رموز الاسترداد الاحتياطية الثمانية في مكان آمن.

### 2. لوحة مالك المتجر (`/ar/admin`)
1. **التحليلات والتصدير**: متابعة صافي الإيرادات (بعد استبعاد الطلبات الملغاة والمسترجعة والمدفوعات المرفوضة أو المنتهية) وتصدير التقارير بصيغ **Excel (`.xlsx`)** و **CSV** و **PDF عربي/إنجليزي**.
2. **إعداد النشاط التجاري**: ضبط الاسم والشعار والعملة الافتراضية ونسبة الضريبة (بنقاط الأساس) وبيانات التواصل وساعات العمل والسياسات ثنائية اللغة وإعدادات نقاط الولاء.
3. **إدارة الفروع**: إنشاء وتعديل الفروع مع تحديد المحافظة والمديرية والإحداثيات وخيارات الاستلام من الفرع والتوصيل.
4. **استوديو القوالب (Theme Studio)**: تخصيص القالب والألوان للوضع الفاتح والداكن والخطوط العربية والإنجليزية وتخطيط الرأس والتذييل وترتيب أقسام الصفحة الرئيسية في وضع **المسودة (Draft)**، ثم المعاينة الآمنة قبل **النشر (Publish)** أو **الاستعادة (Rollback)** لأي إصدار سابق.
5. **الكتالوج والمخزون**: إدارة التصنيفات المتعددة والمنتجات والمتغيرات (SKU/Barcode وسعر مستقل) وضبط كميات المخزون وحد التنبيه لكل فرع (مدير الفرع محصور في فرعه فقط).
6. **الطلبات والمناديب والمرتجعات**: متابعة دورة حياة الطلب، طباعة الفواتير وقسائم التعبئة PDF، تعيين المناديب، ومراجعة طلبات الاسترجاع مع خيار إعادة المخزون واسترداد المبلغ.
7. **مراجعة المدفوعات**: فحص إيصالات الحوالات والمحافظ (جيب، جوالي، فلوسك، كريمي، ون كاش، حوالة بنكية)، مطابقة رقم المرجع، ثم الاعتماد أو الرفض مع ذكر السبب، وإصدار الاسترداد الكلي أو الجزئي.
8. **نطاقات وتسعير التوصيل**: تحديد المناطق الجغرافية (أسماء أو إحداثيات ونصف قطر أو مضلع GeoJSON) وقواعد التسعير (ثابت، حسب المسافة بالكيلومتر، حسب الوزن بالكيلوجرام، حد التوصيل المجاني، ورسوم التوصيل المستعجل).
9. **العروض والولاء**: إدارة الكوبونات والعروض التلقائية والتخفيضات الخاطفة ونقاط الولاء.

### 3. لوحة مدير النظام الأعلى (`/ar/super-admin`)
1. **منشئ الصلاحيات والأدوار**: إنشاء أدوار مخصصة وربطها بالصلاحيات المطلوبة وتعيينها للمستخدمين على مستوى عام أو على مستوى فرع محدد.
2. **حوكمة المستخدمين والتعليق والانتحال المدقق**: تعليق أي مستخدم (يُبطل جميع جلساته فوراً)، وبدء جلسة انتحال مؤقتة وموثقة بالسبب لاستكشاف مشكلات العملاء أو الموظفين (يُمنع منعاً باتاً انتحال `super_admin` آخر أو الانتحال المتداخل).
3. **إدارة الجلسات النشطة**: استعراض كافة الجلسات والأجهزة المتصلة وإلغاء أي جلسة فوراً من الخادم.
4. **سجل التدقيق غير القابل للتعديل**: تتبع كافة العمليات مع الفاعل الحقيقي والفاعل المنتحل والتحقق من سلامة سلسلة التجزئة `SHA-256`.
