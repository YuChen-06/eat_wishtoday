import { expect, test, type Page, type TestInfo } from '@playwright/test';

async function capture(page:Page,info:TestInfo,name:string){const path=info.outputPath(`${name}.png`);await page.screenshot({path,fullPage:true,animations:'disabled'});await info.attach(name,{path,contentType:'image/png'});}
const schoolId='00000000-0000-4000-8000-000000000001';
const campusId='00000000-0000-4000-8000-000000000011';
const offeringId='00000000-0000-4000-8000-000000000061';
const offering={id:offeringId,schoolId,dishId:'00000000-0000-4000-8000-000000000051',dishName:'番茄炒蛋盖饭',stallId:'00000000-0000-4000-8000-000000000041',stallName:'家常窗口',campusId,campusName:'北校区',canteenId:'00000000-0000-4000-8000-000000000021',canteenName:'一号食堂',floorId:'00000000-0000-4000-8000-000000000031',floorLabel:'1层',pricingMode:'fixed',price:'12.00',currency:'CNY',availability:'available',enabled:true,schedules:[],exceptions:[]};

test('Decide keeps all-canteen scope primary and hides system candidate counts',async({page},info)=>{
 await page.clock.install({ time: new Date('2026-10-28T03:30:00.000Z') });
 const browserErrors:string[]=[];page.on('console',message=>{if(message.type()==='error')browserErrors.push(message.text());});page.on('pageerror',error=>browserErrors.push(error.message));
 await page.setViewportSize({width:390,height:844});await page.goto('/');await expect(page.getByTestId('draw')).toBeEnabled();await expect(page.getByText(/\d+ 个当前可选菜品/)).toHaveCount(0);const scope=page.locator('.decision-scope');await expect(scope).not.toHaveAttribute('open','');await capture(page,info,'decide-primary-mobile');await scope.locator('summary').click();
 const canteen=page.getByRole('combobox',{name:'食堂'});await canteen.click();const options=page.getByRole('option');expect(await options.count()).toBeGreaterThan(1);await options.last().click();const favorites=page.getByRole('button',{name:'只从收藏中选择'});await favorites.click();await expect(favorites).toHaveAttribute('aria-pressed','true');
 await page.getByRole('link',{name:'发现',exact:true}).click();await page.getByRole('link',{name:'决定',exact:true}).click();await page.locator('.decision-scope summary').click();await expect(page.getByRole('combobox',{name:'食堂'})).toContainText('全部食堂');await expect(page.getByRole('button',{name:'只从收藏中选择'})).toHaveAttribute('aria-pressed','false');expect(browserErrors).toEqual([]);
});

test('compact student screens omit the announcement slot and request', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => { if (new URL(request.url()).pathname === '/api/v1/announcements') requests.push(request.url()); });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '下一餐，轻松决定' })).toBeVisible();
  await page.getByRole('link', { name: '发现', exact: true }).click();
  await expect(page.locator('.offering-card').first()).toBeVisible();
  await expect(page.getByRole('complementary', { name: '校园公告' })).toHaveCount(0);
  expect(requests).toEqual([]);
});

test('My Submissions labels adopted Offering reports without claiming catalog auto-updates',async({page},info)=>{
 await page.route('**/api/v1/auth/providers',route=>route.fulfill({json:{henau: true}}));await page.route('**/api/auth/get-session',route=>route.fulfill({json:{user:{emailVerified:true},session:{}}}));await page.route('**/api/v1/me',route=>route.fulfill({json:{id:'00000000-0000-4000-8000-000000000071',email:'student@example.test',nickname:'学生',schoolId,defaultCampusId:campusId,schoolIdentityProvider:null,adminAccess:false}}));await page.route('**/api/v1/me/favorites?*',route=>route.fulfill({json:{items:[],nextCursor:null}}));await page.route('**/api/v1/announcements?*',route=>route.fulfill({json:null}));await page.route('**/api/v1/me/submissions',route=>route.fulfill({json:{items:[{id:'00000000-0000-4000-8000-000000000099',kind:'offering_correction',status:'accepted',stallId:null,offeringId,message:'【价格似乎有误】窗口标价与菜单不一致',mediaId:null,resolutionReason:null,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),resolvedAt:new Date().toISOString()}]}}));
 await page.goto('/account');const item=page.locator('.submission-own-item');await expect(item).toContainText('已受理');await expect(item).toContainText('目录信息需另行核实和更新。');await capture(page,info,'my-submissions-mobile');
});

test('authenticated user can submit a contextual correction and reach product feedback',async({page},info)=>{
 await page.setViewportSize({width:390,height:844});await page.route('**/api/v1/auth/providers',route=>route.fulfill({json:{henau: true}}));await page.route('**/api/auth/get-session',route=>route.fulfill({json:{user:{emailVerified:true},session:{}}}));await page.route('**/api/v1/me',route=>route.fulfill({json:{id:'00000000-0000-4000-8000-000000000071',email:'student@example.test',nickname:'学生',schoolId,defaultCampusId:campusId,schoolIdentityProvider:null,adminAccess:false}}));await page.route('**/api/v1/me/favorites?*',route=>route.fulfill({json:{items:[],nextCursor:null}}));await page.route('**/api/v1/announcements?*',route=>route.fulfill({json:null}));await page.route(`**/api/v1/offerings/${offeringId}`,route=>route.fulfill({json:{offering,ratingSummary:{average:null,count:0,distribution:{1:0,2:0,3:0,4:0,5:0}},mealsLast30Days:0,media:{offering:[],dish:[],stall:[]}}}));await page.route(`**/api/v1/offerings/${offeringId}/me`,route=>route.fulfill({json:{mealCount:0,lastMealAt:null,rating:null}}));
 let submitted:any=null;await page.route('**/api/v1/me/submissions',async route=>{if(route.request().method()==='POST'){submitted=route.request().postDataJSON();expect(route.request().headers()['idempotency-key']).toBeTruthy();await route.fulfill({status:201,json:{id:'00000000-0000-4000-8000-000000000099',kind:'offering_correction',status:'pending',stallId:null,offeringId,message:submitted.message,mediaId:null,resolutionReason:null,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),resolvedAt:null}});return;}await route.fulfill({json:{items:[]}});});
 await page.goto(`/offerings/${offeringId}`);await expect(page.getByRole('heading',{name:'你的记录'})).toBeVisible();await capture(page,info,'offering-detail-contribution-mobile');await page.getByText('补充 / 纠正菜品信息').click();await page.getByRole('combobox',{name:'问题类型'}).click();await page.getByRole('option',{name:'价格似乎有误'}).click();await page.getByLabel('补充说明').fill('窗口标价与菜单不一致');await page.getByRole('button',{name:'提交审核'}).click();await expect(page.getByRole('status')).toContainText('已提交');expect(submitted.message).toContain('价格似乎有误');
 await page.goto('/feedback');await expect(page.getByRole('heading',{name:'告诉我们你的建议'})).toBeVisible();await capture(page,info,'product-feedback-mobile');
});
