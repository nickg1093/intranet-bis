// Exercise the real shared choice UI; older baseline retains native selects.
export async function pickChoice(page,id,choice){
 const trigger=page.locator('#'+id+'-trigger');
 const openFilter=id.startsWith('gtfs-')&&await page.locator('#gtfs-filter-toggle').count()&&!await page.locator('#gtfs-filter-dialog').isVisible();
 if(openFilter){await page.locator('#gtfs-filter-toggle').click();await page.locator('#gtfs-filter-dialog').waitFor();}
 if(!await trigger.count())return page.locator('#'+id).selectOption(choice);
 const value=typeof choice==='object'?await page.locator('#'+id+' option').evaluateAll((nodes,label)=>nodes.find(n=>n.textContent===label)?.value,choice.label):choice;
 await trigger.click();
 const panel=page.locator('#'+id+'-choices');
 await panel.waitFor();
 await panel.locator('button[data-value='+JSON.stringify(value)+']').click();
 await panel.waitFor({state:'hidden'});
 await page.waitForFunction(()=>!history.state?.aliChoice);
 if(openFilter){await page.locator('#gtfs-filter-close').click();await page.locator('#gtfs-filter-dialog').waitFor({state:'hidden'});}
}
