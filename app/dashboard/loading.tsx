import styles from "@/components/dashboard-arena.module.css";

export default function DashboardLoading() {
  return (
    <>
      <span role="status" className="sr-only" data-nosnippet="">대회장 데이터를 불러오는 중입니다.</span>
      <div className={styles.arena} aria-hidden="true">
        <div className={`${styles.controls} ${styles.loadingMenu}`}><span /></div>
        <div className={`${styles.frame} ${styles.loadingFrame}`}>
          <div className={styles.stage}>
            <div className={styles.scene}>
              <div className={styles.todayGrid}>
                {Array.from({ length: 8 }, (_, index) => <div key={index} className={`${styles.event} ${styles.loadingEvent}`}><span /><span /><span /></div>)}
              </div>
            </div>
          </div>
          <div className={styles.arenaFoot}><span /></div>
        </div>
      </div>
    </>
  );
}
